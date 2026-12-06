import { describe, expect, it } from 'vitest';
import { inspectHead } from '../formats/inspect.ts';
import { inspectFile } from './read.ts';
import { decodeEntities, findRecordElement, parseXmlRecord } from '../formats/xmlRecords.ts';
import { valueForms } from './patterns.ts';
import { FileScanner, type Hit, type ScanSpec } from './scanner.ts';

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text);

const spec = (values: string[], extra: Partial<ScanSpec> = {}): ScanSpec => ({
  format: 'xml',
  delimiter: ',',
  keyField: 'sku',
  values,
  timestampField: null,
  xmlRecord: { name: 'item', depth: 1 },
  ...extra,
});

/** Scans `text` pushed in pieces of `piece` bytes, with chunks of `chunkSize`. */
function scan(text: string, scanSpec: ScanSpec, chunkSize = 1 << 20, piece = 1 << 20) {
  const data = encoder.encode(text);
  const scanner = new FileScanner(scanSpec, { chunkSize });
  const hits: Hit[] = [];
  for (let at = 0; at < data.length; at += piece) {
    hits.push(...scanner.push(data.subarray(at, at + piece)));
  }
  hits.push(...scanner.finish());
  return { hits, summary: scanner.summary() };
}

const brief = (hits: Hit[]) => hits.map((hit) => `${hit.value}@${hit.line}:${hit.fields['name'] ?? ''}`);

describe('XML records', () => {
  it('flattens a record to paths: children, attributes, repeated children, entities, CDATA', () => {
    const record = `<item id="7" state='a &amp; b'>
      <sku>4711</sku>
      <name><![CDATA[Thyme <organic>]]></name>
      <price currency="EUR">12.50</price>
      <tag>a</tag><tag>b</tag><tag>c</tag>
      <supplier><name>Gr&#252;n &lt;GmbH&gt;</name><!-- a comment --><city/></supplier>
      <note>mixed <b>bold</b> text</note>
      <empty></empty>
      <flag set="1"/>
    </item>`;
    expect(parseXmlRecord(record)).toEqual({
      '@id': '7',
      '@state': 'a & b',
      sku: '4711',
      name: 'Thyme <organic>',
      price: '12.50',
      'price.@currency': 'EUR',
      tag: 'a',
      'tag[2]': 'b',
      'tag[3]': 'c',
      'supplier.name': 'Grün <GmbH>',
      'supplier.city': '',
      note: 'mixed  text',
      'note.b': 'bold',
      empty: '',
      'flag.@set': '1',
    });
    // the order: as in the file, an element's own field before its attributes
    expect(Object.keys(parseXmlRecord('<r><p c="1">2</p></r>'))).toEqual(['p', 'p.@c']);
    // a record that is only text
    expect(parseXmlRecord('<value unit="g">50</value>')).toEqual({ '@unit': 'g', $: '50' });
    expect(parseXmlRecord('<row a="1" b="x&#x9;y"\n c="2"/>')).toEqual({ '@a': '1', '@b': 'x\ty', '@c': '2' });
  });

  it('refuses records that are not well-formed', () => {
    expect(() => parseXmlRecord('<item><sku>1</item>')).toThrow();
    expect(() => parseXmlRecord('<item><sku>1</sku>')).toThrow();
    expect(() => parseXmlRecord('<item a=1/>')).toThrow();
  });

  it('decodes entity and character references, and leaves others as written', () => {
    expect(decodeEntities('a &amp; b &lt;&gt; &quot;&apos; &#228;&#xE4;&#x1F600; &nbsp;')).toBe(
      'a & b <> "\' ää😀 &nbsp;',
    );
  });

  it('finds the record element: the repeated one with fields, shallowest first', () => {
    const find = (text: string, whole = true) => findRecordElement(bytes(text), whole)?.record ?? null;
    expect(find('<?xml version="1.0"?><items><item><sku>1</sku></item><item><sku>2</sku></item></items>')).toEqual({
      name: 'item',
      depth: 1,
    });
    // repeated leaves in a header don't count over records; records may be self-closing rows
    expect(
      find('<export><meta><field>a</field><field>b</field></meta><rows><row id="1"/><row id="2"/></rows></export>'),
    ).toEqual({ name: 'row', depth: 2 });
    // a single record: the root's child with fields, or the root itself
    expect(find('<items><item><sku>1</sku></item></items>')).toEqual({ name: 'item', depth: 1 });
    expect(find('<item><sku>1</sku><name>a</name></item>')).toEqual({ name: 'item', depth: 0 });
    expect(find('<items><item><sku>1</sku></item>', false)).toBeNull();
    // tags in comments, CDATA and attribute values don't count
    expect(
      find(
        '<!DOCTYPE r [<!ENTITY x "<a>">]><r><!-- <a/><a/> --><b t="<a/>"><![CDATA[<a/><a/>]]><c/></b><b><c/></b></r>',
      ),
    ).toEqual({ name: 'b', depth: 1 });
    // elements of text only are fields, even repeated
    expect(find('<book><isbn>1</isbn><author>A</author><author>B</author></book>')).toEqual({
      name: 'book',
      depth: 0,
    });
    // cut inside what may be the first record: what repeats in it may be its fields
    const cut = '<products><product><isbn>1</isbn><contributor role="A01"/><contributor role="B01"/>';
    expect(findRecordElement(bytes(cut), false)).toEqual({ record: { name: 'contributor', depth: 2 }, doubtful: true });
    // a wrapper with records only is no doubt
    expect(findRecordElement(bytes('<r><items><item a="1"/><item a="2"/>'), false)?.doubtful).toBe(false);
  });

  it('reads a longer head when the first record may be larger than the head', async () => {
    const product = (isbn: number) =>
      `<product><isbn>${isbn}</isbn>` +
      '<contributor role="A01"><name>Some Name</name></contributor>'.repeat(2000) +
      '</product>';
    const onix = new Blob([`<products>${product(1)}${product(2)}</products>`]);
    expect(onix.size).toBeGreaterThan(2 * 65536);
    expect(await inspectFile(onix, 'onix.xml')).toMatchObject({
      format: 'xml',
      record: { name: 'product', depth: 1 },
    });
    // a wrapper with fields of its own before many small records looks the same: one longer head, then it is taken
    const items = Array.from({ length: 80_000 }, (_, index) => `<item id="${index}"/>`).join('');
    const wrapped = new Blob([`<export><items><count>80000</count>${items}</items></export>`]);
    expect(wrapped.size).toBeGreaterThan(1 << 20);
    expect(await inspectFile(wrapped, 'items.xml')).toMatchObject({
      format: 'xml',
      record: { name: 'item', depth: 2 },
    });
  });

  it('inspects XML files: the record element and the paths of the first records', () => {
    expect(
      inspectHead(
        bytes(
          '﻿<?xml version="1.0"?>\n<items>\n  <item id="1"><sku>1</sku></item>\n  <item id="2"><sku>2</sku><x/></item>\n</items>\n',
        ),
        true,
      ),
    ).toMatchObject({ format: 'xml', record: { name: 'item', depth: 1 }, columns: ['@id', 'sku', 'x'] });
    expect(inspectHead(bytes('<items><item><sku>1</sku></item><item><sku>'), false)).toMatchObject({
      format: 'xml',
      columns: ['sku'],
    });
    expect(inspectHead(bytes(`<items><item><note>${'x'.repeat(100)}`), false)).toMatchObject({
      format: null,
      incomplete: true,
    });
    expect(inspectHead(bytes('<a>text</a>'), true)).toMatchObject({
      format: null,
      reason: expect.stringContaining('XML'),
    });
  });

  it('knows the forms a value takes in XML', () => {
    expect(valueForms('A&B', 'xml')).toEqual(['A&B', 'A&amp;B']);
    expect(valueForms('a"b', 'xml')).toEqual(['a"b', 'a&quot;b']);
    expect(valueForms('Grün', 'xml')).toEqual(['Grün', 'Gr&#252;n', 'Gr&#xfc;n', 'Gr&#xFC;n']);
  });
});

describe('FileScanner (XML)', () => {
  const file = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- <item><sku>4711</sku></item> -->',
    '<export at="2026-01-01">',
    '  <meta><sku>4711</sku></meta>',
    '  <items>',
    '    <item><sku>1</sku><name>a</name><at>2026-01-01</at></item>',
    '    <item>',
    '      <sku>4711</sku>',
    '      <name>b</name>',
    '    </item>',
    '    <item><sku>2</sku><name>c</name><note>4711</note></item>',
    '    <item><sku><![CDATA[4711]]></sku><name>d &amp; e</name></item>',
    '    <item><sku>47110</sku><name>f</name></item>',
    '    <item sku="4711"><name>g</name></item>',
    '  </items>',
    '</export>',
    '',
  ].join('\n');
  const items = spec(['4711'], { xmlRecord: { name: 'item', depth: 2 } });

  it('finds records by a path - not the value elsewhere, not in a comment, not a longer key', () => {
    const { hits, summary } = scan(file, { ...items, timestampField: 'at' });
    expect(brief(hits)).toEqual(['0@7:b', '0@12:d & e']);
    expect(hits[0]?.fields).toEqual({ sku: '4711', name: 'b' });
    expect(hits[0]?.offset).toBe(file.indexOf('<item>\n'));
    expect(summary).toMatchObject({ firstTimestamp: '2026-01-01', unparsable: 0, lines: 16, columns: ['sku', 'name'] });
    // an attribute as the key
    expect(brief(scan(file, { ...items, keyField: '@sku' }).hits)).toEqual(['0@14:g']);
  });

  it('counts a record cut off at the end, and says when there are no records', () => {
    const cut = scan('<items><item><sku>4711</sku></item><item><sku>4711</sku>', spec(['4711']));
    expect(brief(cut.hits)).toEqual(['0@1:']);
    expect(cut.summary.unparsable).toBe(1);
    expect(() => scan('<items><other/></items>', spec(['4711']))).toThrow(/no <item> records/);
  });

  it('finds the same hits whatever the chunk boundaries (random files)', () => {
    let seed = 11;
    const random = (n: number) => {
      // in 32 bits (a product beyond 2^53 loses its low bits), and the high bits (the low ones repeat soon)
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >>> 16) % n;
    };
    const parts = [
      '<sku>4711</sku>',
      '<sku>47</sku>',
      '<note>4711</note>',
      '<!-- <item><sku>4711</sku></item> -->',
      '<![CDATA[ </item> <item> ]]>',
      '<x a="</item> > 4711"/>',
      "<y b='<item>'>t</y>",
      '<?pi </item> ?>',
      '<sku>A&amp;4711</sku>',
      '\n  ',
      '<n><m>4711</m></n>',
    ];
    for (let round = 0; round < 40; round++) {
      const records: string[] = [];
      for (let r = 0; r < 20; r++) {
        const inner = Array.from({ length: 1 + random(4) }, () => parts[random(parts.length)]).join('');
        records.push(random(5) === 0 ? `<item sku="4711"/>` : `<item n="${r}">${inner}</item>`);
      }
      const text = `<?xml version="1.0"?>\n<!DOCTYPE items [<!ELEMENT items ANY>]>\n<items>\n${records.join('\n')}\n</items>\n`;
      const values = ['4711', 'A&4711'];
      const expected = scan(text, spec(values)).hits;
      expect(expected.length).toBeGreaterThan(0);
      for (const [chunkSize, piece] of [
        [1, 1],
        [5, 3],
        [17, 64],
        [64, 7],
      ] as const) {
        expect(scan(text, spec(values), chunkSize, piece).hits).toEqual(expected);
      }
    }
  });
});
