import { encodeWindows1252 } from '../formats/encoding.ts';
import { rarestByte, type Pattern } from './find.ts';

/** The formats a file can be scanned as: CSV / TSV, JSON Lines, a JSON array of records, XML records. */
export type RecordFormat = 'csv' | 'jsonl' | 'json' | 'xml';

const encoder = new TextEncoder();

/**
 * How a key value can appear in the raw bytes of a file - every form is a pattern of its own:
 * - in UTF-8, and in windows-1252 if that differs (non-ASCII values; the file's encoding isn't known yet);
 * - CSV: with quotes doubled, as inside a quoted field (`a"b` -> `a""b`);
 * - JSON: with JSON escapes (`a"b` -> `a\"b`), and with every non-ASCII character as `\uXXXX` (in lower- and
 *   upper-case hex), as some writers escape them;
 * - XML: with `&` and `<` escaped as in text, also with `>`, and also with quotes as in attributes; each of these
 *   also with every non-ASCII character as a character reference (`&#252;`, `&#xfc;`, `&#xFC;`). Other ways to
 *   write a value (a reference for an ASCII character, a comment inside it) aren't found.
 * The prefilter only finds candidates: the key field of each candidate record is compared after parsing.
 */
export function valueForms(value: string, format: RecordFormat): string[] {
  const forms = new Set([value]);
  if (format === 'csv' && value.includes('"')) {
    forms.add(value.replaceAll('"', '""'));
  }
  if (format === 'xml') {
    const text = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
    const greater = text.replaceAll('>', '&gt;');
    const attribute = greater.replaceAll('"', '&quot;').replaceAll("'", '&apos;');
    const reference = (form: string, code: (point: number) => string) =>
      form.replace(/[\u0080-\u{10ffff}]/gu, (char) => `&#${code(char.codePointAt(0) ?? 0)};`);
    for (const form of [text, greater, attribute]) {
      forms.add(form);
      forms.add(reference(form, (point) => String(point)));
      forms.add(reference(form, (point) => `x${point.toString(16)}`));
      forms.add(reference(form, (point) => `x${point.toString(16).toUpperCase()}`));
    }
  } else if (format !== 'csv') {
    const escaped = JSON.stringify(value).slice(1, -1);
    forms.add(escaped);
    const ascii = escaped.replace(/[\u0080-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
    forms.add(ascii);
    forms.add(ascii.replace(/\\u([0-9a-f]{4})/g, (_, hex: string) => `\\u${hex.toUpperCase()}`));
  }
  return [...forms];
}

/**
 * The byte patterns for a set of key values (`values[i]` -> patterns with `value: i`), each anchored on its byte
 * that is rarest by `frequencies` (from the file's first chunk). Empty values get no pattern.
 */
export function buildPatterns(values: readonly string[], format: RecordFormat, frequencies: Uint32Array): Pattern[] {
  const patterns: Pattern[] = [];
  values.forEach((value, index) => {
    if (value === '') {
      return;
    }
    const seen = new Set<string>();
    for (const form of valueForms(value, format)) {
      for (const bytes of [encoder.encode(form), encodeWindows1252(form)]) {
        if (bytes === null || bytes.length === 0) {
          continue;
        }
        const key = bytes.join(',');
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        patterns.push({ bytes, value: index, anchor: rarestByte(bytes, frequencies) });
      }
    }
  });
  return patterns;
}
