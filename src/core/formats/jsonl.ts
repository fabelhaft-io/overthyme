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

/** A non-empty object (not an array, not a raw number): flattened into paths. */
function isObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !isRaw(value) &&
    Object.keys(value).length > 0
  );
}

/**
 * `indexArrays`: arrays that hold objects are flattened by index (`items[0].sku`) - for a column holding JSON, where
 * a change deep in a list should show as that one field. Otherwise (and arrays of scalars always) they stay JSON text.
 */
function flattenInto(
  object: Record<string, unknown>,
  prefix: string,
  fields: Record<string, string>,
  indexArrays = false,
): void {
  for (const [key, value] of Object.entries(object)) {
    place(prefix === '' ? key : `${prefix}.${key}`, value, fields, indexArrays);
  }
}

function place(path: string, value: unknown, fields: Record<string, string>, indexArrays: boolean): void {
  if (isObject(value)) {
    flattenInto(value, path, fields, indexArrays);
  } else if (indexArrays && Array.isArray(value) && value.some(isObject)) {
    value.forEach((item, index) => place(`${path}[${index}]`, item, fields, indexArrays));
  } else {
    fields[path] = scalarText(value);
  }
}

/** Text that is a JSON object or array (by its first and last character - parsed only then). */
export function looksLikeJson(text: string): boolean {
  const value = text.trim();
  return (value.startsWith('{') && value.endsWith('}')) || (value.startsWith('[') && value.endsWith(']'));
}

/**
 * The fields of a record with the columns that hold a JSON object or array expanded into paths below the column's
 * name - `Data` = `{"price": 12.50, "tags": ["a"]}` becomes `Data.price` = `12.50`, `Data.tags` = `["a"]` - in the
 * place of the column. Values that aren't valid JSON stay as they are.
 */
export function expandJsonColumns(fields: Record<string, string>): Record<string, string> {
  let expanded: Record<string, string> | null = null;
  const names = Object.keys(fields);
  names.forEach((name, index) => {
    const text = fields[name] ?? '';
    const value = looksLikeJson(text) ? tryParseJson(text) : undefined;
    if (value !== undefined && (isObject(value) || (Array.isArray(value) && value.some(isObject)))) {
      if (expanded === null) {
        // the first JSON column: the columns before it as they are
        expanded = {};
        for (const before of names.slice(0, index)) {
          expanded[before] = fields[before] ?? '';
        }
      }
      place(name, value, expanded, true);
    } else if (expanded !== null) {
      expanded[name] = text;
    }
  });
  return expanded ?? fields;
}

function tryParseJson(text: string): unknown {
  try {
    return parseJson(text);
  } catch {
    return undefined; // not JSON after all: the text stays as it is
  }
}

function scalarText(value: unknown): string {
  return isRaw(value) ? value.rawJSON : typeof value === 'string' ? value : JSON.stringify(value);
}
