/**
 * CSV / TSV records as text: one record (which may span lines inside quoted fields) into its fields, and the
 * delimiter of a file from its first lines. Lenient like spreadsheet programs and deltastic's tokenizer: a quote
 * opens a quoted field only at the start of a field, `""` inside it is a quote, and text after a closing quote is
 * appended to the field.
 */

/** Delimiters looked for, in order of preference when they split equally well. */
export const DELIMITERS = [',', ';', '\t', '|'] as const;

/** The fields of one record (its text without the line ending; a trailing CR is dropped). */
export function parseRecord(text: string, delimiter: string): string[] {
  const fields: string[] = [];
  const end = text.endsWith('\r') ? text.length - 1 : text.length;
  let field = '';
  let i = 0;
  let atFieldStart = true;
  while (i < end) {
    const char = text[i] as string;
    if (atFieldStart && char === '"') {
      // a quoted field: up to the closing quote, `""` is a quote
      i++;
      for (;;) {
        const close = text.indexOf('"', i);
        if (close === -1 || close >= end) {
          field += text.slice(i, end);
          i = end;
          break;
        }
        field += text.slice(i, close);
        if (text[close + 1] === '"' && close + 1 < end) {
          field += '"';
          i = close + 2;
          continue;
        }
        i = close + 1;
        break;
      }
      atFieldStart = false;
      continue;
    }
    if (char === delimiter) {
      fields.push(field);
      field = '';
      atFieldStart = true;
      i++;
      continue;
    }
    // unquoted text up to the next delimiter (or a quote right after a closing one: appended as text)
    let next = text.indexOf(delimiter, i);
    if (next === -1 || next > end) {
      next = end;
    }
    field += text.slice(i, next);
    i = next;
    atFieldStart = false;
  }
  fields.push(field);
  return fields;
}

/**
 * The delimiter that splits the first lines of a file into the same number of fields (at least two), or null.
 * Lines are split naively (quotes ignored): good enough to judge, and a quoted delimiter rarely changes the verdict.
 */
export function detectDelimiter(head: string): string | null {
  const lines = head
    .split('\n')
    .slice(0, 20)
    .filter((line) => line.trim() !== '');
  // the last line may be cut
  if (lines.length > 2) {
    lines.pop();
  }
  let best: string | null = null;
  let bestScore = 0;
  for (const delimiter of DELIMITERS) {
    const counts = lines.map((line) => parseRecord(line, delimiter).length);
    const first = counts[0] ?? 0;
    if (first < 2) {
      continue;
    }
    const same = counts.filter((count) => count === first).length / counts.length;
    const score = same * 1000 + first;
    if (same >= 0.8 && score > bestScore) {
      best = delimiter;
      bestScore = score;
    }
  }
  return best;
}

/** The name of a CSV file's column without a header (`index` from 0), and of values beyond the header's columns. */
export function columnName(index: number): string {
  return `Column ${index + 1}`;
}
