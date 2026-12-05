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

/** A guess at the key column: a name that sounds like an identifier, else the first column. */
export function guessKeyColumn(columns: readonly string[]): string {
  return (
    columns.find((column) => /^(id|key|sku|ean|isbn|gtin|nr|no)$/i.test(column)) ??
    columns.find((column) => /(^|[_ .-])(id|key|nr)$|(sku|ean|isbn|gtin|nummer|number|code)$/i.test(column)) ??
    columns[0] ??
    ''
  );
}

/** A guess at the timestamp column, or null. */
export function guessTimestampColumn(columns: readonly string[]): string | null {
  return (
    columns.find((column) => /(timestamp|updated|modified|changed|created|date|time|datum|zeit|stand)/i.test(column)) ??
    columns.find((column) => /(_at|^at|^ts|^when)$/i.test(column)) ??
    null
  );
}
