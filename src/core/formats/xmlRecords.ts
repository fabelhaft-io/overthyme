/**
 * The records of an XML file (CLAUDE.md, "Scan"): the elements of one name at one depth - `<item>` in
 * `<items><item>...</item><item>...</item></items>` - found by following the markup byte by byte (tags with quoted
 * attributes, comments, CDATA sections, processing instructions, a DOCTYPE). Text between tags needs no state, so a
 * chunk is only ever cut at a `<`: a record or a piece of markup still open at the end of a chunk is read again with
 * the next one, from its start. The records the prefilter points into are parsed by {@link parseXmlRecord}.
 */
import { decodeRecord } from './encoding.ts';
import type { WalkResult } from './jsonRecords.ts';

/** Which elements are the records: their name (as written, with a prefix if any) and their number of ancestors. */
export interface XmlRecordElement {
  name: string;
  depth: number;
}

const LT = 0x3c;
const GT = 0x3e;
const SLASH = 0x2f;
const BANG = 0x21;
const QUESTION = 0x3f;
const QUOTE = 0x22;
const APOSTROPHE = 0x27;
const OPEN_BRACKET = 0x5b;
const CLOSE_BRACKET = 0x5d;
const DASH = 0x2d;
const SPACE = 0x20;

const START = 1;
const END = 2;
/** a comment, CDATA section, processing instruction or declaration */
const OTHER = 3;

const COMMENT = [...'<!--'].map((char) => char.charCodeAt(0));
const CDATA = [...'<![CDATA['].map((char) => char.charCodeAt(0));

/** One piece of markup that starts at a `<`, as read by {@link readMarkup} (reused: no object per tag). */
class Markup {
  kind = 0;
  /** the index after its closing `>` */
  end = 0;
  nameStart = 0;
  nameEnd = 0;
  /** a start tag that ends with `/>` */
  selfClosing = false;
  /** a start tag with attributes */
  attributes = false;
}

/** How many of `prefix`'s bytes `buffer` holds at `at` (all of them: it starts with it). */
function matching(buffer: Uint8Array, at: number, prefix: readonly number[]): number {
  let count = 0;
  while (count < prefix.length && at + count < buffer.length && buffer[at + count] === prefix[count]) {
    count++;
  }
  return count;
}

/** The index after the first `>` from `from` that follows `before` (one or two bytes), or -1. */
function closing(buffer: Uint8Array, from: number, before: number, twice: boolean): number {
  for (let gt = buffer.indexOf(GT, from); gt >= 0; gt = buffer.indexOf(GT, gt + 1)) {
    if (gt - from >= (twice ? 2 : 1) && buffer[gt - 1] === before && (!twice || buffer[gt - 2] === before)) {
      return gt + 1;
    }
  }
  return -1;
}

/** The end of a name from `from`: the first byte that is white space, `/` or `>` (or `to`). */
function nameEnd(buffer: Uint8Array, from: number, to: number): number {
  let p = from;
  while (p < to) {
    const c = buffer[p] as number;
    if (c <= SPACE || c === SLASH || c === GT) {
      break;
    }
    p++;
  }
  return p;
}

/** Reads the markup at `buffer[at]` (a `<`) into `markup`; false if it doesn't end in the buffer. */
function readMarkup(buffer: Uint8Array, at: number, markup: Markup): boolean {
  const length = buffer.length;
  if (at + 1 >= length) {
    return false;
  }
  const next = buffer[at + 1] as number;
  let end: number;
  if (next === SLASH) {
    const gt = buffer.indexOf(GT, at + 2);
    if (gt < 0) {
      return false;
    }
    markup.kind = END;
    markup.nameStart = at + 2;
    markup.nameEnd = nameEnd(buffer, at + 2, gt);
    markup.end = gt + 1;
    return true;
  }
  if (next === QUESTION) {
    end = closing(buffer, at + 2, QUESTION, false);
  } else if (next === BANG) {
    const comment = matching(buffer, at, COMMENT);
    const cdata = matching(buffer, at, CDATA);
    if (comment === COMMENT.length) {
      end = closing(buffer, at + 4, DASH, true);
    } else if (cdata === CDATA.length) {
      end = closing(buffer, at + 9, CLOSE_BRACKET, true);
    } else if (at + comment === length || at + cdata === length) {
      // cut before it can tell
      return false;
    } else {
      end = declarationEnd(buffer, at + 2);
    }
  } else {
    return readStartTag(buffer, at, markup);
  }
  if (end < 0) {
    return false;
  }
  markup.kind = OTHER;
  markup.end = end;
  return true;
}

/** The end of a declaration like `<!DOCTYPE x [ <!ENTITY y "z"> ]>`: quotes and an internal subset skipped. */
function declarationEnd(buffer: Uint8Array, from: number): number {
  let brackets = 0;
  for (let p = from; p < buffer.length; p++) {
    const c = buffer[p] as number;
    if (c === QUOTE || c === APOSTROPHE) {
      const close = buffer.indexOf(c, p + 1);
      if (close < 0) {
        return -1;
      }
      p = close;
    } else if (c === OPEN_BRACKET) {
      brackets++;
    } else if (c === CLOSE_BRACKET) {
      brackets--;
    } else if (c === GT && brackets <= 0) {
      return p + 1;
    }
  }
  return -1;
}

/** A start tag: its name, and its `>` after any quoted attribute values (which may hold `>`). */
function readStartTag(buffer: Uint8Array, at: number, markup: Markup): boolean {
  const length = buffer.length;
  const end = nameEnd(buffer, at + 1, length);
  let attributes = false;
  for (let p = end; p < length; p++) {
    const c = buffer[p] as number;
    if (c === QUOTE || c === APOSTROPHE) {
      const close = buffer.indexOf(c, p + 1);
      if (close < 0) {
        return false;
      }
      p = close;
    } else if (c === GT) {
      markup.kind = START;
      markup.nameStart = at + 1;
      markup.nameEnd = end;
      markup.selfClosing = buffer[p - 1] === SLASH;
      markup.attributes = attributes;
      markup.end = p + 1;
      return true;
    } else if (c > SPACE && c !== SLASH) {
      attributes = true;
    }
  }
  return false;
}

function sameName(buffer: Uint8Array, markup: Markup, name: Uint8Array): boolean {
  if (markup.nameEnd - markup.nameStart !== name.length) {
    return false;
  }
  for (let index = 0; index < name.length; index++) {
    if (buffer[markup.nameStart + index] !== name[index]) {
      return false;
    }
  }
  return true;
}

/**
 * Follows the markup of an XML file chunk by chunk and reports its records: the elements named `record.name` with
 * `record.depth` ancestors. Assumes the file is well-formed; nesting is only counted, not checked.
 */
export class XmlRecords {
  /** a record element was seen */
  seen = false;
  /** the last walk ended inside a record (not in other markup between records) */
  openRecord = false;
  private readonly name: Uint8Array;
  private readonly level: number;
  private depth = 0;
  /** the depth where the next buffer starts after {@link rewind} */
  private openDepth = 0;
  private firstFound = false;
  private readonly markup = new Markup();

  constructor(record: XmlRecordElement) {
    this.name = new TextEncoder().encode(record.name);
    this.level = record.depth;
  }

  /**
   * Follows `buffer`, which continues where the last call stopped - or, after {@link rewind}, starts with what was
   * open. `candidates`: prefilter positions in the buffer, ascending; the records that hold one are returned (null:
   * every record). `open`: where the record or the markup still open at the end of the buffer starts, or -1.
   */
  walk(buffer: Uint8Array, candidates: readonly number[] | null, wantFirst: boolean): WalkResult {
    const all = candidates === null;
    const positions = candidates ?? [];
    const markup = this.markup;
    const level = this.level;
    const records: number[] = [];
    let first: [number, number] | null = null;
    let depth = this.depth;
    let recordStart = -1;
    let open = -1;
    let next = 0;
    let candidate = positions.length > 0 ? (positions[0] as number) : Infinity;
    const length = buffer.length;
    let p = 0;
    while (p < length) {
      // text to the next `<`, and the closing `>` of an end tag, in plain loops: the gaps are short, and with an
      // `indexOf` call for each the walker measured ~340 MB/s instead of ~780 (one core, Node)
      while (p < length && buffer[p] !== LT) {
        p++;
      }
      if (p >= length) {
        break;
      }
      const lt = p;
      if (lt + 1 < length && buffer[lt + 1] === SLASH) {
        let gt = lt + 2;
        while (gt < length && buffer[gt] !== GT) {
          gt++;
        }
        if (gt < length) {
          markup.kind = END;
          markup.end = gt + 1;
        } else {
          markup.kind = 0;
        }
      } else if (!readMarkup(buffer, lt, markup)) {
        markup.kind = 0;
      }
      if (markup.kind === 0) {
        // cut by the end of the buffer: read again from here (or from the record it is in)
        if (recordStart < 0) {
          open = lt;
          this.openDepth = depth;
        }
        break;
      }
      p = markup.end;
      let ended = false;
      if (markup.kind === START) {
        if (recordStart < 0 && depth === level && sameName(buffer, markup, this.name)) {
          recordStart = lt;
          this.seen = true;
        }
        if (!markup.selfClosing) {
          depth++;
        } else {
          ended = recordStart === lt;
        }
      } else if (markup.kind === END) {
        if (depth > 0) {
          depth--;
        }
        ended = depth === level && recordStart >= 0;
      }
      if (ended) {
        if (!this.firstFound) {
          this.firstFound = true;
          if (wantFirst) {
            first = [recordStart, p];
          }
        }
        while (candidate < recordStart) {
          candidate = next + 1 < positions.length ? (positions[++next] as number) : Infinity;
        }
        if (all || candidate < p) {
          records.push(recordStart, p);
          while (candidate < p) {
            candidate = next + 1 < positions.length ? (positions[++next] as number) : Infinity;
          }
        }
        recordStart = -1;
      }
    }
    if (recordStart >= 0) {
      open = recordStart;
      this.openDepth = level;
    }
    this.openRecord = recordStart >= 0;
    this.depth = depth;
    return { records, first, open };
  }

  /** The next buffer starts with what was open (it is read again): the depth goes back to where that started. */
  rewind(): void {
    this.depth = this.openDepth;
  }
}

/**
 * Which elements of an XML file are its records, from its head (`whole`: the whole file): the element that repeats
 * under one parent and has attributes or child elements, the shallowest of them (then the most frequent) - or, in a
 * file with a single record, the root's first child with attributes or children, or else the root itself. Elements
 * of text only (`<author>A</author><author>B</author>`) are fields, never records. Null if nothing repeats
 * (`whole`: and nothing has fields either).
 *
 * `doubtful`: the head ends inside an element that may be the first record - one below the root, seen once, still
 * open, with children of several names (`<product><isbn/><contributor/><contributor/>...` cut off). What repeats
 * inside it may be its fields, not the records: a longer head would tell. (A wrapper with fields of its own before
 * its records looks the same, so a longer head is read only once, see `inspectFile`.)
 */
export function findRecordElement(
  head: Uint8Array,
  whole: boolean,
): { record: XmlRecordElement; doubtful: boolean } | null {
  interface Seen {
    name: string;
    path: string;
    depth: number;
    count: number;
    /** has attributes or child elements */
    structured: boolean;
    order: number;
  }
  const seen = new Map<string, Seen>();
  /** the open elements, with the names of their children so far */
  const stack: { path: string; element: Seen; children: Set<string> }[] = [];
  const markup = new Markup();
  for (let p = 0; p < head.length;) {
    const lt = head.indexOf(LT, p);
    if (lt < 0 || !readMarkup(head, lt, markup)) {
      break;
    }
    p = markup.end;
    if (markup.kind === START) {
      const name = decodeRecord(head.subarray(markup.nameStart, markup.nameEnd)).text;
      const parent = stack.at(-1);
      const path = `${parent?.path ?? ''}/${name}`;
      let element = seen.get(path);
      if (!element) {
        element = { name, path, depth: stack.length, count: 0, structured: false, order: seen.size };
        seen.set(path, element);
      }
      element.count++;
      element.structured ||= markup.attributes;
      if (parent) {
        parent.element.structured = true;
        parent.children.add(name);
      }
      if (!markup.selfClosing) {
        stack.push({ path, element, children: new Set() });
      }
    } else if (markup.kind === END) {
      stack.pop();
    }
  }
  const elements = [...seen.values()];
  const repeated = elements
    .filter((element) => element.count >= 2 && element.structured)
    .sort((a, b) => a.depth - b.depth || b.count - a.count || a.order - b.order);
  const found =
    repeated[0] ??
    (whole
      ? (elements.find((element) => element.depth === 1 && element.structured) ??
        elements.find((element) => element.depth === 0 && element.structured))
      : undefined);
  if (!found) {
    return null;
  }
  const doubtful =
    !whole &&
    stack.some(
      (open) =>
        open.element.depth >= 1 &&
        open.element.count === 1 &&
        open.children.size > 1 &&
        found.path.startsWith(`${open.path}/`),
    );
  return { record: { name: found.name, depth: found.depth }, doubtful };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Text with its entity and character references replaced (others, from a DTD, stay as written). */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (reference, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : reference;
    }
    return ENTITIES[name] ?? reference;
  });
}

interface Frame {
  name: string;
  /** the element's field name: its path below the record */
  path: string;
  /** how often each child name was seen, to number repeated children */
  children: Map<string, number>;
  text: string;
  hasChildren: boolean;
  attributes: boolean;
}

/**
 * The fields of one XML record (the record element's markup): child elements by path below the record
 * (`price`, `supplier.name`), attributes with an `@` (`@id`, `price.@currency`), a repeated child numbered from its
 * second occurrence (`tag`, `tag[2]`, `tag[3]`, like XPath), entities decoded and CDATA as text. An element with
 * neither children nor text is an empty field (unless it has attributes: then they are its fields); text next to
 * child elements is the element's own field, trimmed (the record's own text: `$`). Throws for markup that isn't
 * well-formed.
 */
export function parseXmlRecord(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  const stack: Frame[] = [];
  let p = 0;
  let root = true;
  while (p < text.length) {
    const lt = text.indexOf('<', p);
    if (lt < 0) {
      break;
    }
    if (lt > p) {
      const top = stack.at(-1);
      if (top) {
        top.text += decodeEntities(text.slice(p, lt));
      }
    }
    if (text.startsWith('<!--', lt)) {
      p = until(text, '-->', lt + 4);
    } else if (text.startsWith('<![CDATA[', lt)) {
      const end = until(text, ']]>', lt + 9);
      const top = stack.at(-1);
      if (top) {
        top.text += text.slice(lt + 9, end - 3);
      }
      p = end;
    } else if (text.startsWith('<?', lt)) {
      p = until(text, '?>', lt + 2);
    } else if (text.startsWith('<!', lt)) {
      p = until(text, '>', lt + 2);
    } else if (text.startsWith('</', lt)) {
      p = until(text, '>', lt + 2);
      const name = text.slice(lt + 2, p - 1).trim();
      const frame = stack.pop();
      if (frame?.name !== name) {
        throw new SyntaxError(`unexpected </${name}>`);
      }
      close(frame, fields);
    } else {
      const tag = readTag(text, lt);
      p = tag.end;
      const parent = stack.at(-1);
      let path: string;
      if (root) {
        root = false;
        path = '';
      } else if (!parent) {
        // markup after the record element: not part of it
        throw new SyntaxError('more than one element');
      } else {
        const count = (parent.children.get(tag.name) ?? 0) + 1;
        parent.children.set(tag.name, count);
        parent.hasChildren = true;
        path = join(parent.path, count > 1 ? `${tag.name}[${count}]` : tag.name);
        // the element's own field first, the fields of its attributes after it
        fields[path] = '';
      }
      for (const [name, value] of tag.attributes) {
        fields[join(path, `@${name}`)] = value;
      }
      const frame: Frame = {
        name: tag.name,
        path,
        children: new Map(),
        text: '',
        hasChildren: false,
        attributes: tag.attributes.length > 0,
      };
      if (tag.selfClosing) {
        close(frame, fields);
      } else {
        stack.push(frame);
      }
    }
  }
  if (stack.length > 0 || root) {
    throw new SyntaxError('the record element is not closed');
  }
  return fields;
}

function join(path: string, name: string): string {
  return path === '' ? name : `${path}.${name}`;
}

/** The index after `end` from `from`; throws if it isn't there. */
function until(text: string, end: string, from: number): number {
  const at = text.indexOf(end, from);
  if (at < 0) {
    throw new SyntaxError(`no ${end}`);
  }
  return at + end.length;
}

/** The field of a closed element: its text (only if it has any, for one with attributes), or its trimmed text. */
function close(frame: Frame, fields: Record<string, string>): void {
  const name = frame.path === '' ? '$' : frame.path;
  const text = frame.hasChildren ? frame.text.trim() : frame.text;
  if (text !== '' || (!frame.hasChildren && !frame.attributes && frame.path !== '')) {
    fields[name] = text;
  } else if (frame.path !== '') {
    delete fields[name];
  }
}

const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;

/** A start tag at `text[at]`: its name, attributes (values with entities decoded) and end. */
function readTag(
  text: string,
  at: number,
): { name: string; attributes: [string, string][]; selfClosing: boolean; end: number } {
  let p = at + 1;
  while (p < text.length && !/[\s/>]/.test(text[p] as string)) {
    p++;
  }
  const name = text.slice(at + 1, p);
  const attributes: [string, string][] = [];
  for (;;) {
    while (p < text.length && /\s/.test(text[p] as string)) {
      p++;
    }
    if (p >= text.length) {
      throw new SyntaxError(`<${name} is not closed`);
    }
    if (text[p] === '>') {
      return { name, attributes, selfClosing: false, end: p + 1 };
    }
    if (text.startsWith('/>', p)) {
      return { name, attributes, selfClosing: true, end: p + 2 };
    }
    ATTRIBUTE.lastIndex = p;
    const match = ATTRIBUTE.exec(text);
    if (!match) {
      throw new SyntaxError(`<${name}> has an attribute without a quoted value`);
    }
    // line breaks and tabs in attribute values are spaces in XML
    attributes.push([match[1] as string, decodeEntities((match[2] ?? match[3] ?? '').replace(/[\t\r\n]/g, ' '))]);
    p += match[0].length;
  }
}
