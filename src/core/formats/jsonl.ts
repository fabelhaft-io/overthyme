/**
 * JSON Lines: one JSON object per line. A record's fields are its values flattened to paths - `{"a": {"b": 1}}`
 * becomes `a.b` - with scalars as text (strings as they are, numbers, booleans and null as written by
 * `JSON.stringify`); arrays and empty objects stay JSON text in one field.
 */

/** The fields of one parsed JSON value, by path. A value that isn't an object is one field named `$`. */
export function flattenJson(value: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fields['$'] = scalarText(value);
    return fields;
  }
  flattenInto(value as Record<string, unknown>, '', fields);
  return fields;
}

function flattenInto(object: Record<string, unknown>, prefix: string, fields: Record<string, string>): void {
  for (const [key, value] of Object.entries(object)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length > 0) {
      flattenInto(value as Record<string, unknown>, path, fields);
    } else {
      fields[path] = scalarText(value);
    }
  }
}

function scalarText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
