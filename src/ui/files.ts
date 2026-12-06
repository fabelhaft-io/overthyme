import { dateInName, detectTimestampFormat, parseTimestamp } from '../core/history/timestamp.ts';

/**
 * The files to search: from a dropped folder (walked recursively), dropped files, or the file / folder pickers.
 * They stay `File` objects - references to the disk, read later in chunks by the workers, never copied.
 */

export interface FileEntry {
  file: File;
  /** the path below the dropped or chosen folder (`exports/2026-01-02.csv`), or the name */
  path: string;
  /** false: excluded by the user */
  included: boolean;
}

/** Natural order: `export_9` before `export_10`, case ignored. */
export const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Files nobody means to search: hidden files and what operating systems leave in folders. */
function ignored(name: string): boolean {
  return name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(name);
}

/** Sorted by path (natural order), ignoring hidden and system files, all included. */
export function toEntries(files: readonly { file: File; path: string }[]): FileEntry[] {
  return files
    .filter(({ file }) => !ignored(file.name))
    .map(({ file, path }) => ({ file, path, included: true }))
    .sort((a, b) => naturalOrder.compare(a.path, b.path));
}

/** The files of a file input (`webkitRelativePath` is set when a folder was chosen). */
export function fromFileList(list: FileList | null): FileEntry[] {
  return toEntries([...(list ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name })));
}

function readAll(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  // readEntries returns the entries in batches (100 in Chromium): call it until it returns none
  return new Promise((resolve, reject) => {
    const entries: FileSystemEntry[] = [];
    const more = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) {
          resolve(entries);
          return;
        }
        for (const entry of batch) {
          entries.push(entry);
        }
        more();
      }, reject);
    more();
  });
}

async function walk(entry: FileSystemEntry, out: { file: File; path: string }[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push({ file, path: entry.fullPath.replace(/^\//, '') });
  } else if (entry.isDirectory) {
    for (const child of await readAll((entry as FileSystemDirectoryEntry).createReader())) {
      await walk(child, out);
    }
  }
}

/** The files of a drop: folders are walked recursively; items without an entry are taken as plain files. */
export async function fromDataTransfer(transfer: DataTransfer): Promise<FileEntry[]> {
  const found: { file: File; path: string }[] = [];
  // entries must be taken synchronously, before the first await: the items are gone after the event
  const items = [...transfer.items].filter((item) => item.kind === 'file');
  const entries = items.map((item) => ({ entry: item.webkitGetAsEntry?.() ?? null, file: item.getAsFile() }));
  for (const { entry, file } of entries) {
    if (entry) {
      await walk(entry, found);
    } else if (file) {
      found.push({ file, path: file.name });
    }
  }
  return toEntries(found);
}

/**
 * How the list of files can be sorted - its order is the order the history reads them in: by path (natural order),
 * the date in the file name, the modification date, or (after a search) the timestamp of each file's first record.
 * There is no creation date: a browser's `File` only has `lastModified`.
 */
export type FileSort = 'name' | 'date-in-name' | 'modified' | 'first-record';

/**
 * The entries sorted. Files a sort can't place (no date in the name, no first timestamp) go last; ties keep the
 * natural path order. `firstTimestamps`: path -> the timestamp of its first record, for `first-record`.
 */
export function sortEntries(
  entries: readonly FileEntry[],
  by: FileSort,
  firstTimestamps: ReadonlyMap<string, string> = new Map(),
): FileEntry[] {
  let key: (entry: FileEntry) => number = () => 0;
  if (by === 'date-in-name') {
    key = (entry) => {
      const date = dateInName(entry.file.name);
      return date === null ? Infinity : Date.parse(date);
    };
  } else if (by === 'modified') {
    key = (entry) => entry.file.lastModified;
  } else if (by === 'first-record') {
    const format = detectTimestampFormat([...firstTimestamps.values()]);
    key = (entry) => {
      const text = firstTimestamps.get(entry.path);
      return (text !== undefined && format !== null ? parseTimestamp(text, format) : null) ?? Infinity;
    };
  }
  const keys = new Map(entries.map((entry) => [entry, key(entry)]));
  return [...entries].sort((a, b) => (keys.get(a) ?? 0) - (keys.get(b) ?? 0) || naturalOrder.compare(a.path, b.path));
}

/** `list` with the item at `from` moved to `to` (both positions in it). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = from >= 0 && from < next.length ? next.splice(from, 1) : [];
  if (item !== undefined) {
    next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  }
  return next;
}

/** A guess at the key column: a name that sounds like an identifier, else the first column. */
export function guessKeyColumn(columns: readonly string[]): string {
  return (
    columns.find((column) => /^@?(id|key|sku|ean|isbn|gtin|nr|no)$/i.test(column)) ??
    columns.find((column) => /(^|[_ .@-])(id|key|nr)$|(sku|ean|isbn|gtin|nummer|number|code)$/i.test(column)) ??
    columns[0] ??
    ''
  );
}

/** Words that make a column name a timestamp's (`updated_at`, `createdAt`, `Datum`, `Stand`)... */
const TIME_WORDS =
  /^(timestamp|ts|updated|modified|changed|created|inserted|date|datetime|time|at|when|datum|zeit|zeitpunkt|zeitstempel|stand|stichtag)$/;
/** ...or end a German compound with (`Lieferdatum`, `Erfassungszeit`, `Zeitstempel`)... */
const TIME_ENDINGS = /(datum|zeit|zeitpunkt|stempel)$/;
/** ...unless the name ends with a word that says it is something else (`created_by`, `update_count`, `time_zone`). */
const NOT_TIME = /^(by|id|nr|no|count|user|von|flag|type|typ|zone|format|status)$/;

/** The words of a column name's last part: `meta.updatedAt` -> `updated`, `at`. */
function nameWords(column: string): string[] {
  const last = column.slice(column.lastIndexOf('.') + 1);
  return last
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9äöüß]+/)
    .filter((word) => word !== '');
}

/**
 * A guess at the timestamp column, or null: by the words of its name (whole words: `bestand`, stock, is no `stand`)
 * if its `samples` - when there are any - are timestamps; or, if no name says so (a file without a header), the
 * first column whose `samples` are mostly dates (not Unix times: an id of ten digits would look like one).
 */
export function guessTimestampColumn(
  columns: readonly string[],
  samples: Readonly<Record<string, readonly string[]>> = {},
): string | null {
  const values = (column: string) => (samples[column] ?? []).filter((value) => value.trim() !== '');
  const timed = (column: string) => values(column).length === 0 || detectTimestampFormat(values(column)) !== null;
  return (
    // the start of a temporal table's period first: its end matches "time" too
    columns.find((column) =>
      /^(valid_?from|sys_?start_?time|period_?start|start_?time|g(ue|ü)ltig_?ab)$/i.test(column),
    ) ??
    columns.find((column) => {
      const words = nameWords(column);
      const last = words.at(-1);
      return (
        last !== undefined &&
        !NOT_TIME.test(last) &&
        words.some((word) => TIME_WORDS.test(word) || TIME_ENDINGS.test(word)) &&
        timed(column)
      );
    }) ??
    columns.find((column) => {
      const format = detectTimestampFormat(values(column));
      return format === 'iso' || format === 'german' || format === 'us';
    }) ??
    null
  );
}
