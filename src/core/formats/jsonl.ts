/**
 * JSON records (a line of JSON Lines, an element of a JSON array). A record's fields are its values flattened to
 * paths - `{"a": {"b": 1}}` becomes `a.b` - with scalars as text: strings as they are, booleans and null as
 * written by `JSON.stringify`, numbers as written in the file (`12.50` stays `12.50`, a 20-digit id keeps its
 * digits) where the browser can say so (`JSON.rawJSON`), else as `JSON.stringify` writes them; arrays and empty
 * objects stay JSON text in one field.
 */

interface RawJson {
  rawJSON: string;
}

const json = JSON as unknown as {
  rawJSON?: (text: string) => RawJson;
  isRawJSON?: (value: unknown) => value is RawJson;
};

/** Numbers as raw JSON of their source text (where the reviver gets it: JSON.parse source text access). */
function exactNumbers(_key: string, value: unknown, context?: { source?: string }): unknown {
  return typeof value === 'number' && context?.source !== undefined && json.rawJSON
    ? json.rawJSON(context.source)
    : value;
}

const isRaw = (value: unknown): value is RawJson => json.isRawJSON?.(value) ?? false;

/** `JSON.parse`, keeping numbers as written. */
export function parseJson(text: string): unknown {
  return JSON.parse(text, exactNumbers as (key: string, value: unknown) => unknown);
}

/** The fields of one parsed JSON value, by path. A value that isn't an object is one field named `$`. */
export function flattenJson(value: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value) || isRaw(value)) {
    fields['$'] = scalarText(value);
    return fields;
  }
  flattenInto(value as Record<string, unknown>, '', fields);
  return fields;
}

function flattenInto(object: Record<string, unknown>, prefix: string, fields: Record<string, string>): void {
  for (const [key, value] of Object.entries(object)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      !isRaw(value) &&
      Object.keys(value).length > 0
    ) {
      flattenInto(value as Record<string, unknown>, path, fields);
    } else {
      fields[path] = scalarText(value);
    }
  }
}

function scalarText(value: unknown): string {
  return isRaw(value) ? value.rawJSON : typeof value === 'string' ? value : JSON.stringify(value);
}
