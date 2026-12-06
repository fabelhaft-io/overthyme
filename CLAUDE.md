# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this project is

`overthyme` is an open-source, **browser-only** tool that follows **one record through many files**: the user drops
in a folder of exports (hundreds of files, each up to several GB), names the record by a **key column and value**
(e.g. `sku = 4711`) and a **timestamp column**, and gets that record's complete history - every version in time
order and what changed between consecutive versions. Anyone can clone and run it locally; a hosted version is the
same static build.

It is a sibling of **deltastic** (`../deltastic`, `fabelhaft-io/deltastic`), which compares two files by structure.
Same author, same license, same principles and stack: where this file says "as in deltastic", deltastic's
`CLAUDE.md` is the reference and its code may be copied (see "Code from deltastic").

**Current state: M6 (brand, ready for 0.1.0).** Files or a folder are dropped or chosen (or one of two examples
is made in the browser: daily snapshots, or a temporal table export with a JSON column), listed (some can be left
out, the order sorted or arranged by hand), the first file gives the columns (CSV header, or the paths of the first
JSON records - JSON Lines or one large array - or of the first XML records), and a key column, key value(s) and timestamp column are searched for
by a pool of workers - with progress, cancel, the hit limit and failed files reported. Each key value's history is
shown as it is found (provisional until the scan ends): a timeline, a version table, a field history with a step
chart and the records found, in either order, with `n` / `p` through the versions and export as CSV / JSON; the
options (snapshots or change log, timestamp format, a temporal table's period end, JSON columns field by field,
ignored columns, spaces, case) recompute it at once. CI, the Docker image and Pages are set up; not yet released.
Follow the stack and layout below; if a decision here turns out to be wrong, change this file in the same commit.
The order of work is in `PLAN.md` (local, git-ignored - it may not exist in every clone).

## Principles (don't break these)

1. **Client-side only.** No backend, no uploads, no network requests at runtime (`fetch`, XHR, WebSocket, beacons).
   A feature that needs a server does not go into this app. Enforced the same three ways as in deltastic:
   - the production build injects a CSP `<meta>` tag (`default-src 'none'`, `connect-src 'none'`, `worker-src blob:`);
   - every worker is started **inline** (`?worker&inline`, a `blob:` URL), so it inherits the page's policy - a worker
     loaded from its own URL would get that response's (missing) CSP headers and could fetch freely. This holds for
     every worker of the pool (see "Architecture");
   - ESLint forbids `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `WebTransport` and `sendBeacon` in
     `src/`, and an e2e test proves in a real browser that requests are blocked on the page and in a blob worker.
2. **Hosted = local.** One static build, no host-specific code paths. Only two things are set at build time: the
   base path (`OVERTHYME_BASE`, GitHub Pages serves under `/overthyme/`) and `OVERTHYME_OFFICIAL`, which adds the
   operator's own pages (imprint, privacy policy) and the support link to the official instance - as in deltastic.
3. **No third parties at runtime.** No CDNs, external fonts, analytics, error reporting or telemetry. Everything is
   bundled, so the app also works offline.
4. **Stream, never hold.** Input files are never read as a whole, neither into memory nor into the DOM. Memory grows
   with the **hits** (the rows of the record asked for), not with the input: 365 GB of input and 365 hits must cost
   about as much memory as 1 GB and 365 hits. A step that needs a whole file in memory is a design bug.
5. **Permissive licenses only** for dependencies (MIT, BSD, ISC, Apache-2.0). Check the license before adding a
   package, and check that it runs in a Web Worker (no DOM access). overthyme itself is **Apache-2.0** (`LICENSE`,
   `NOTICE`). The build ships the license texts of all bundled dependencies and fails on a non-permissive one (as in
   deltastic: `scripts/third-party-licenses.mjs`).
6. **Synthetic test data only.** Fixtures and benchmark files are hand-written or generated; never commit real
   customer, company or personal data.

## Stack

As in deltastic:

- **TypeScript** (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`), **Vite**,
  **React**, **npm**, Node.js 24 (`.nvmrc`). Imports use explicit `.ts` / `.tsx` extensions, so Node runs `core/`
  directly (type stripping, see `bench/`).
- **Vitest** for unit tests (`*.test.ts` next to the code, Node environment), **Playwright** (Chromium) for end-to-end
  tests in `e2e/` against the production build, ESLint (flat config) + Prettier (120 columns, single quotes; Markdown
  is formatted by hand and excluded), axe for accessibility.
- No runtime dependencies besides React. Parsers are our own (streaming, resumable at any chunk boundary, positioned
  errors), as in deltastic.

## Code from deltastic

overthyme starts by **copying** what it shares with deltastic, not by depending on it: both are young, and a shared
package would freeze APIs that are still moving. Candidates (paths in deltastic):

| What                                                     | From deltastic                                         |
| -------------------------------------------------------- | ------------------------------------------------------ |
| Vite config: CSP `<meta>`, base path, official switch    | `vite.config.ts`, `src/ui/official.ts`                 |
| license check and `THIRD-PARTY-LICENSES.txt`             | `scripts/third-party-licenses.mjs`                     |
| `TaskContext` (checkpoint / progress / cancel)           | `src/core/model/task.ts`                               |
| worker protocol: typed requests, dispatcher, client      | `src/worker/`                                          |
| decoding (BOM, strict UTF-8, windows-1252), line splitting | `src/core/formats/text/`                             |
| CSV tokenizer (streaming, resumable)                     | `CsvTokenizer` in `src/core/reformat/csv.ts`           |
| JSON lexer (streaming, exact numbers) - not taken: M5 needs only the structure, see "Scan" | `src/core/reformat/json.ts` |
| 53-bit string hashes                                     | `src/core/model/hash.ts`                               |
| design tokens, light / dark, theme toggle, a11y patterns | `src/ui/styles.css`, `src/ui/theme.ts`                 |
| canvas sizing, download, tabs keys, `n` / `p`, element height (copied in M4) | `src/ui/analysis/canvas.ts`, `src/ui/download.ts`, `src/ui/tabs.ts`, `src/ui/useChangeKeys.ts`, `src/ui/text/useElementHeight.ts` |
| CI, Docker image, nginx headers, Dependabot              | `.github/`, `Dockerfile`, `docker/`                    |
| e2e: privacy / CSP, accessibility, no sideways scrolling | `e2e/`                                                 |

Copy the code with its tests, adapt names (`DELTASTIC_*` -> `OVERTHYME_*`), and say in the commit message where it
came from. Same author and license, so no extra attribution is needed. If both projects keep fixing the same
module, revisit extracting it into a shared package (e.g. `@fabelhaft-io/streamkit`).

## Commands

```bash
npm install
npm run dev            # dev server (no CSP - it only exists in the build)
npm run build          # static build into dist/ + license files; OVERTHYME_BASE=/overthyme/ for GitHub Pages,
                       #   OVERTHYME_OFFICIAL=true for the official instance (imprint, privacy policy, support link)
npm run preview        # serve dist/ on http://localhost:4173
npm test               # vitest (unit tests)
npm run test:e2e       # playwright against the build - run `npm run build` first,
                       #   and once `npx playwright install chromium`
npm run typecheck
npm run lint           # eslint + prettier --check
npm run format         # prettier --write
npm run licenses:check # license allow-list check without building
npm run bench:generate # synthetic exports into bench/out/ (-- --files 8 --mib 512 [--quoted] [--format jsonl|json|xml]
                       #   [--gzip] [--out bench/out/x])
npm run bench          # scan throughput in Node, one thread (-- bench/out/x [--mode stream] [--chunk 4])
npm run bench:browser  # scan throughput in Chromium with a worker pool (-- bench/out/x [--workers 1,4,8])
```

In Git Bash on Windows, `OVERTHYME_BASE=/overthyme/ npm run build` gets the path rewritten to a Windows path: prefix
it with `MSYS_NO_PATHCONV=1`. `npm run test:e2e` needs the same `OVERTHYME_BASE` and `OVERTHYME_OFFICIAL` as the
build it tests (the legal-page tests run only with `OVERTHYME_OFFICIAL=true`, the check that other builds leave them
out only without).

Before pushing: `npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e`.

## Architecture

```
files (many) -> scheduler -> worker pool -> per file: chunks -> prefilter -> candidate records -> parse -> key check
                                                                                                        |
views / export <- versions + field diffs <- order by timestamp <- hits (small) <------------------------/
```

```
src/
  core/                 # framework-free, no DOM: runs in the workers, in tests and (later) in a CLI
    model/              # TaskContext (from deltastic)
    formats/            # encoding.ts (BOM, UTF-8 / windows-1252), csv.ts (records, delimiter), jsonl.ts (paths,
                        #   exact numbers), jsonRecords.ts (the records of a JSON array: structure across chunks),
                        #   xmlRecords.ts (XML: the record element, its records across chunks, fields by path),
                        #   inspect.ts (format, delimiter and columns from a file's head)
    scan/               # find.ts (prefilter), patterns.ts (the byte forms of a key value), records.ts (quoted
                        #   fields, record boundaries, line counting), scanner.ts (FileScanner -> Hit[]),
                        #   read.ts (scanBlob: slices or a gzip stream, readHead, inspectFile)
    history/            # timestamp.ts (formats, detection, dates in file names), history.ts (buildHistory:
                        #   order, observations incl. absences, versions, field changes; guessMode)
    limits.ts           # hit budget, key values per scan
  worker/               # protocol.ts (scan request, hit / progress / done / failed events), scan.ts (the worker),
                        #   pool.ts (workers, queue largest first, crash handling)
  ui/                   # React: DropZone + files.ts (folder walk, guesses), FilesPanel, RecordForm + record.ts,
                        #   useScan (pool state, throttled renders, revision), ScanProgress, HistoryPage,
                        #   example.ts ("Try an example"), WindowedTable, canvas.ts / download.ts / tabs.ts /
                        #   useChangeKeys.ts / useElementHeight.ts (from deltastic);
                        #   history/: HistoryView (per key value: options -> buildHistory, tabs, export, n / p),
                        #   HistoryOptions, Timeline, Tables (versions, records), FieldChart + series.ts,
                        #   export.ts, labels.ts
e2e/                    # Playwright tests against the production build
bench/                  # generators for large synthetic files (written to bench/out/, git-ignored) + throughput
test/fixtures/<format>/ # small synthetic file sets plus the expected history
```

- `core/` must not import from `ui/` or touch the DOM; keep it usable from Node.
- Scanning runs in **workers**; the main thread only renders and collects hits. The hits are few (bounded by the
  hit budget), so the history is computed from them on the main thread, with plain functions from `core/`.

### Input

- A **folder** dropped onto the page (`DataTransferItem.webkitGetAsEntry`, all browsers; `readEntries` returns
  batches - call it until it returns none) or chosen with `<input webkitdirectory>`, or single files. The files
  stay `File` objects: references to the disk, read with `file.slice()` / `file.stream()`, never copied.
- Files are listed with name, size and modification date before anything is read; the user can exclude some.
- **Columns come from the first file's header** (CSV) or first record (JSON): the key column and the timestamp
  column are picked from a list. Other files are matched **by column name**; a file without the key column is
  reported and skipped, not silently ignored. The key value is typed in; several values (one per line) are searched
  in the same pass.
- **Guessed columns** (`files.ts`): the key column by an identifier-like name (`id`, `sku`, `@id`, `..._nr`), else
  the first. The timestamp column: a temporal table's period start first, then a name with a time word as a whole
  word of its last part (`updated_at`, `createdAt`, `item.@at`, `Stand`; German compounds by their ending:
  `Lieferdatum`, `Erfassungszeit`) - not `bestand` or `Zustand`, not a name ending in `by`, `count`, `zone`, ... -
  whose values in the head are timestamps (if it has any), then a column whose values are dates.
- The **licenses, imprint and privacy pages** hide the history page instead of unmounting it: the files, a running
  search and its result are there again on the way back (`n` / `p` don't act while it is hidden).
- **Footer**: the GitHub repository, Licenses (official build: also Imprint, Privacy, Ko-fi), and at its right end
  "More from fabelhaft" - the overview of the family's tools at <https://fabelhaft-io.github.io/overview/> (repo
  `fabelhaft-io/overview`); below 48rem, where it would wrap, a green button as wide as the page instead (two links,
  CSS shows one). External links open in a new tab.
- **CSV without a header row**: detected when a value in the first row looks like data - a number or a date
  (`looksLikeHeader` in `formats/inspect.ts`; a row of text only counts as a header). The form's checkbox "The
  first row holds the column names" says otherwise. Without a header every row is data (`ScanSpec.header: false`),
  the columns are `Column 1`, `Column 2`, ... (`columnName`), the form shows a value with each name, and the
  timestamp column is the first whose values are dates (not Unix times - ids look like them).

### Scan

- **Worker pool**: `navigator.hardwareConcurrency - 1` workers (at least 1, at most 8, measured), each scanning one
  file at a time; the scheduler hands out files largest first, so the last file isn't a big one. Each worker
  reads its file in 16 MiB slices, each starting where the incomplete last record of the previous one began
  (gzip: a stream, the incomplete record carried over).
- **Prefilter on bytes**: the key value is encoded once into each form it can take in the file (UTF-8 and
  windows-1252, CSV quoting, JSON escapes; UTF-16 files are reported, not scanned); each chunk is searched for those
  bytes (`Uint8Array.indexOf` on the rarest byte, then compare). Only around a hit is a record cut out (back to the
  previous record start, forward to the next end) and parsed. Chunks are never decoded to strings as a whole.
- **Key check**: the parsed record's key field must **equal** the value (both trimmed; case counts) - the
  prefilter only finds candidates (`47` is inside `4711`, or in another column).
- **Record boundaries**: a line feed ends a record unless, in CSV, it is inside a quoted field. Quoted fields are
  found like spreadsheet programs read CSV: a quote opens one only at the start of a field, `""` inside it is a
  quote, any other quote is text (`12" vinyl`). Only quote bytes are visited, so this is always on (measured: a
  file with quotes everywhere still scans at ~1.3 GB/s with 8 workers). Records with line breaks inside work in any
  chunking (a randomized test checks that hits don't depend on chunk boundaries).
- **JSON arrays** (`formats/jsonRecords.ts`): the records are the objects of the **first array of objects** in the
  file - `[{...}, ...]`, or inside a wrapper like `{"exported": "...", "items": [{...}, ...]}` (later objects at that
  depth inside an array count too). Their boundaries need the nesting, so the walker follows the structure through
  every byte (strings with escapes, `{ } [ ]`, a stack of container kinds, deeper than 1,024 levels is an error),
  carrying its state from chunk to chunk; the prefilter positions say which complete records to decode and parse.
  A record still open at a chunk's end is read again from its `{` with the next chunk (the state rewound to just
  before it, like CSV's incomplete last line). A file that ends inside a record counts it as unparsable; one without
  an array of objects is a `ScanError`. The same randomized chunk-boundary test as for CSV. deltastic's JSON lexer
  wasn't copied: it builds tokens and values, this needs only the structure (measured variants in "Limits &
  performance").
- **XML** (`formats/xmlRecords.ts`): the records are the elements of one name at one depth (number of ancestors),
  chosen from the file's head by `findRecordElement`: the element that repeats under one parent and has attributes
  or child elements, the shallowest (then the most frequent) - `<item>` in `<items>`, `<row>` in
  `<export><rows>` past a `<meta>` with repeated leaves; a file with one record: the root's child with fields, or the
  root. Elements of text only are fields, even repeated (`<author>` in `<book>`). A head that ends inside what may be
  the first record (below the root, seen once, open, children of several names - an ONIX `<product>` with
  thousands of `<contributor>`s) is doubtful: what repeats inside may be its fields, so the head is read again
  once, with 1 MiB (a wrapper with fields of its own before its records looks the same, and is taken then). The walker follows the markup byte by byte - tags with quoted attribute values (which may hold `>`),
  comments, CDATA, processing instructions, a DOCTYPE with an internal subset - and only counts depth, assuming
  well-formed XML. Text between tags needs no state, so instead of carrying a lexer state across chunks a chunk is
  cut only at a `<`: a record still open at the end is read again from its start, other markup still open from its
  `<` (`rewind` restores the depth there). A record is parsed by `parseXmlRecord` (no DOMParser in workers): child
  elements by path below the record (`supplier.name`), attributes with `@` (`@id`, `price.@currency`), a repeated
  child numbered from its second occurrence like XPath (`tag`, `tag[2]` - so a record that gains a second tag shows
  one new field, not a renamed one), entities and character references decoded, CDATA as text, an element's own
  field before its attributes' fields; text next to child elements is the element's field, trimmed (the record's
  own: `$`). The prefilter also looks for the value XML-escaped (`&amp;`, `&lt;`, `&gt;`, quotes) and with non-ASCII
  characters as character references; a value written otherwise (a reference for an ASCII character, a comment
  inside it) isn't found. Each XML file is inspected by the worker for its own record element. A file that ends
  inside a record counts it as unparsable; one without the record element is a `ScanError`. The same randomized
  chunk-boundary test as for CSV and JSON.
- **JSON Lines or JSON array** is decided per file (`inspect.ts`): JSON Lines if the first line is a complete object
  (a pretty-printed document's first line is just `{`) - unless the whole file is that one line and holds an array
  of objects. Files can be mixed: the worker inspects each non-CSV file and scans it as what it is. A first JSON (or XML)
  record larger than the 64 KiB head is read again with 1 MiB, then 16 MiB.
- **Numbers as written**: JSON records are parsed with a reviver that keeps every number's source text
  (`JSON.rawJSON`, "JSON.parse source text access": Chromium 114+, Firefox 135+, recent Safari): `12.50` stays
  `12.50` and a 20-digit id keeps its digits, so neither hides nor invents a change. Older browsers fall back to
  `JSON.parse`'s numbers.
- **Hits** go to the main thread in throttled batches (at most every ~100 ms): file, byte offset, line number and the
  record's fields as strings. A hit budget (`LIMITS.hits`, 200,000) stops the scan with a message if the key value
  matches too many rows ("is this really a key?"), instead of running out of memory. Never `push(...hits)`: a batch
  can hold more hits than a call takes arguments (it overflowed the stack at 200,000).
- **Progress** is bytes read of bytes total, per file and in all, with a throughput (MB/s) and an estimate of the
  time left. **Cancel** terminates the workers (frees their memory at once); hits found so far stay visible.

### History

`core/history/history.ts`, `buildHistory(files, hits, options)`: plain functions on one key value's hits, run on the
page and again whenever an option changes (cheap: the hits are bounded by the hit budget).

- **Snapshots or change log** (`mode`): in snapshot mode every file is one moment, and a scanned file without the
  record means it was **absent** then ("gone" / "back again"; before its first appearance "not there yet"); in
  change-log mode absence means nothing. A file whose scan failed or didn't finish says nothing in either mode.
  The mode is guessed - change log if any file holds the record more than once, else snapshots - and the user can
  switch it.
- **Order**: snapshots - the files in the order of the list of files (`fileOrder`: file indexes; see "Order of the
  files" below), each file's records by line. Change log - the records by their timestamp; records without a usable
  one after the others. Timestamps are milliseconds; equal ones are ordered by the rest of the fraction
  (`subMillisecond`: two updates of a temporal table can be microseconds apart), then by the period end (rows of
  one transaction share a start, the history row's period is empty), then - and untimed records - by file order,
  then line.
- **Timestamps** (`timestamp.ts`): ISO 8601 (with or without time, fraction, zone - `Z`, `+01:00`, `+0100`, or
  `+01` as PostgreSQL writes `timestamptz`; also `20260314`), day.month.year
  (`14.03.2026 08:30`), month/day/year (`03/14/2026 8:30 AM`), Unix seconds / milliseconds. Times without a zone are
  read as UTC - only the order matters, and every value of one column is read the same way. The format is detected
  from up to 1,000 values (the one most of them parse in, if at least half; ties: the list order, so
  `03/04/2026` alone counts as day-first) and can be overridden. Views show the text as written.
- **Versions**: consecutive observations with the same state are one version. The state is the record's fields
  without the ignored ones and the timestamp field (it changes every time by definition), values trimmed (on by
  default) and, if asked, lower-cased. Each version lists the field changes (changed / added / removed) against the
  **last present version** - so "back again" shows what differs from before the gap, and nothing if the record came
  back unchanged. Changes are compared with the same normalization, but show the values as written.
- **Temporal tables** (one export of `SELECT ... FOR SYSTEM_TIME ALL`): a change log in one file. The timestamp
  column is the period's start (`ValidFrom`, `SysStartTime`, ... are guessed before other time-like names, since the
  end matches "time" too), `periodEndField` its end (`ValidTo`, `SysEndTime`, `gueltig_bis`, ...: `guessPeriodEnd`,
  changeable under "Valid until"). The period end never makes a version (it differs in every row, also after an
  update that changed nothing). A record whose period ends before the next one starts - or the last one, if its
  end isn't open (empty, or from 9999 on: SQL Server writes `9999-12-31 23:59:59.9999999`) - was deleted then: an
  absence is inserted ("gone", then "back again" if it was inserted again). Fractions of seconds are truncated, not
  rounded, so the open end stays in 9999. Only in change-log mode (`periodEnd(options)`): in snapshots a column
  named like a period end (an offer's `gueltig_bis`) is data like any other.
- **JSON in columns** (`expandJson`, on by default; the option shows only when a column holds JSON): a column whose
  value is a JSON object (or an array of objects) is expanded into paths below its name (`expandJsonColumns` in
  `formats/jsonl.ts`: `Data.price`, `Data.suppliers[0].lead_days`; arrays of objects by index, arrays of scalars stay
  one field as JSON text), in the column's place, numbers as written. So a change deep in the JSON shows as that
  field, can be ignored on its own and has a field history. Text that only looks like JSON stays as it is.
- **Reported**: snapshots with the record more than once in a file (each record is an observation - "are these
  change logs?"), records whose timestamp doesn't parse, a timestamp column no format fits.
- `src/core/history/readme.test.ts` generates the README's example (365 daily snapshots), scans and builds it.

### Views

`ui/history/HistoryView.tsx`: per key value (a select when several were searched), the options, then four views in
ARIA tabs (arrow keys / Home / End), an order toggle (oldest / newest first) and an export menu.

- **Order of the files** (`ui/FilesPanel.tsx`, behind the "Show the files" button; "Clear" removes the files): the
  list's order is the order the history reads the files in. Buttons sort it (`sortEntries` in `ui/files.ts`: name, date in the name, modification date,
  and after a search with a timestamp column the timestamp of each file's first record; files a sort can't place
  last), then rows are dragged (HTML drag and drop) or moved with their arrow buttons (keyboard, touch; focus stays
  on the moved row's button, a live region says where it went). A new order needs no new search: `HistoryPage`
  maps the list onto the scan's files and the history follows; including or leaving out files clears the result.
  There is no "date created": a browser's `File` only has `lastModified`. The history options point to the list.
- **While the scan runs** the history is built from what was found so far and marked provisional: files not yet
  done count as not scanned (they say nothing). `useScan` changes `hits` and `status` in place and counts a
  `revision` for every change that matters (hits, a file done or failed, the phase - not progress), which the view
  memoizes on.
- **Timeline**: one entry per version with its time range (timestamps as written, else the date in the file name,
  else the file name), the kind (symbol and word - never colour alone), the first version's fields and every later
  version's changes, and where it was first seen. 500 entries, then "Show more" (the table has all).
- **Table** and **Records found**: `WindowedTable` renders only the visible rows between two spacer rows, with a
  fixed row height (28 px, cells don't wrap). The hit budget bounds the rows, so 200,000 x 28 px stays below the
  heights browsers allow and the scrollbar is never scaled - simpler than deltastic's windowing. Changed cells:
  background, bold, and a hidden "changed from X to" for screen readers.
- **Field history**: one field (default: the one that changes most, numbers first); if all its values are numbers
  a step chart on a canvas (`ui/canvas.ts` from deltastic; by time if every observation has one in order, else
  evenly; gaps where the record is absent; ticks on 1 / 2 / 5 steps), always the runs of values below (the
  accessible form of the chart). Numbers: `12.50`, `1,5`, `1e3` - not `1.234,50` or units.
- **`n` / `p`** step through the versions in display order (timeline: focused; table: marked and scrolled to); in
  the other views they switch to the timeline.
- **Export** (`export.ts`): versions (one row each: kind, from, to, count, source, every field, changes) or records
  (file, line, fields) as CSV (RFC 4180, CRLF, with a BOM; a value a spreadsheet would run as a formula - starting
  with `=`, `+`, `-`, `@`, and not a number - gets a `'` in front) or JSON; named `overthyme-<key value>-<kind>.<ext>`;
  saved as a download from a blob URL - nothing leaves the machine.
- **Try an example** (`example.ts`): 120 daily snapshots of 240 articles made in the browser with a seeded random
  generator (nothing shipped or fetched); article 4711 changes stock and price, is gone for ten days, comes back at
  a new price and is discontinued. The search starts by itself once the columns are known.
- **Try a temporal table** (`temporalExampleEntries`): one CSV export of a SQL Server temporal table - current rows
  first, then the history, as SQL Server returns them - with `ValidFrom` / `ValidTo` and the raw data in a JSON
  column `Data`; article 4711 changes inside the JSON, is deleted for ten days and inserted again, gets an update
  that changes nothing, and is discontinued.

### Worker protocol

Plain `postMessage`, as in deltastic, but much smaller: a scan worker serves one request type and has nothing else
to answer meanwhile, so deltastic's dispatcher (priorities, superseding, chunked work) is not needed.
`worker/protocol.ts`: the page sends `scan` (a file, its index, the spec); the worker answers with throttled `hits`
and `progress` events and ends with `done` (the file's summary, its delimiter) or `failed` (`scanError`: the file
can't be scanned - no key column, UTF-16, a record that never ends - as opposed to an unexpected error). The pool
(`worker/pool.ts`) keeps the queue on the page, reuses a worker for the next file, replaces one that crashed (its
file fails) and terminates all of them on cancel. Each worker is started inline (`?worker&inline`).

## Limits & performance

Target: **365 files of 1 GB each** (365 GB) scanned in the time the disk needs to deliver them - the scan must be
I/O-bound on a local SSD, not CPU-bound.

- **Measured in M1** (`npm run bench:browser`: Chromium, the real core in a worker pool, files chosen through a
  file input; a 20-core desktop; files in the OS cache, so this is what the scan can do, not the disk):

  | Files (8-16 x 512 MiB)                     | 1 worker  | 4 workers | 8 workers | 12 workers |
  | ------------------------------------------ | --------- | --------- | --------- | ---------- |
  | reading only (`slice().arrayBuffer()`)     | 350 MB/s  | 700 MB/s  | 2.3 GB/s  |            |
  | CSV, no quotes                             | 190-270   | 0.9-1.0 G | 1.4-1.9 G | 1.4 G      |
  | CSV, quoted names, a line break in 1 of 50 | 150 MB/s  | 680 MB/s  | 1.3 GB/s  |            |
  | JSON Lines                                 | 230 MB/s  | 1.3 GB/s  | 1.9 GB/s  |            |
  | gzip CSV (MB/s of unpacked data)           | 340 MB/s  | 940 MB/s  | 1.4 GB/s  |            |
  | JSON array, pretty-printed (M5)            | 320 MB/s  | 850 MB/s  | 1.4-1.7 G |            |
  | XML, an element per value, indented        | 320 MB/s  | 830 MB/s  | 1.4 GB/s  |            |

  So on a desktop with 8 workers the scan keeps up with a SATA SSD (~0.5 GB/s) several times over and comes close to
  an NVMe SSD; 365 GB take ~4 minutes from the OS cache. On 4 cores (3 workers) expect ~0.7 GB/s, ~9 minutes.
- **Decisions from it**: `blob.slice().arrayBuffer()` reads of **16 MiB** (1 MiB: -30 %, `blob.stream()`: -45 %:
  its chunks are 64 KiB and have to be joined), read at the scanner's resume position so the incomplete last record
  is read again instead of copied (`FileScanner.feed`); `stream()` only for gzip. The pool has **one worker per core
  but one, at most 8** (12 were no faster). Line feeds are counted four bytes at a time (SWAR, 2x an `indexOf`
  loop); the prefilter anchors on the pattern's rarest byte (`find.ts`). Quoted fields are always tracked
  (`QuotedFields`, only the quotes are visited): a file without quotes costs one `indexOf` per chunk, so there is no
  separate fast path to switch from.
- **JSON arrays** (M5): the walker visits every byte, the one part of the scan that does. Measured on one core
  (best of 8, 400 MB of pretty-printed records): a state flag checked per byte ~500 MB/s, a lookup table and
  skipping strings with `indexOf` slower, the shape kept - one comparison skips every byte below `[` but the quote,
  strings in an inner loop - ~550 MB/s inside the class (~700 bare). With 8 workers that is near the CSV numbers.
- **XML**: the walker visits every byte too. With an `indexOf` call for the next `<` and for each end tag's `>` it
  measured ~340 MB/s on one core (Node, walker alone); with plain byte loops ~780 MB/s - the gaps between tags are
  short, so the call costs more than it saves.
- **Node** (`npm run bench`, one thread, `fs.openAsBlob`): ~230 MB/s (JSON arrays and XML ~200 MB/s) - Node's blob reading alone is ~500 MB/s and
  doesn't overlap with the scan. Use it to compare changes to the core, the browser numbers for limits.
- Profile of one 1 GiB CSV in Node: waiting for reads ~1.7 s, prefilter ~1.2 s, joining chunks ~0.8 s (gone with
  `feed`), line counting and quote tracking ~0.4 s each.
- **No per-file size limit** for scanning: offsets are plain numbers (exact up to 2^53), never `Uint32` - files
  over 4 GiB must work.
- **Hit budget**: hits are kept with their fields; at ~1 KB per hit, 1 M hits are ~1 GB. The limit is set by
  measuring, with a message that says what to do (more specific key, fewer files).
- **Background tabs**: browsers throttle timers in background tabs; the scan must not depend on `setTimeout`
  ticks in the workers. Tell the user to keep the tab open (not necessarily in front) - measure what Chromium and
  Firefox actually do.
- **Network shares**: reading from a mapped drive works like a local file but at network speed; the progress
  shows MB/s so the user sees why.

## Accessibility and design

As in deltastic: WCAG 2.1 AA checked with axe in the e2e tests (every view, light and dark, phone width), every
control a `button` or form control, changes never shown by colour alone (symbols), light / dark following the
system with a header toggle, design tokens in `ui/styles.css`, system fonts only, one breakpoint (`40rem`), no page
scrolls sideways on a phone.

**Brand** (M6): a sprig of thyme as the logo - the stem is the timeline, each pair of leaves a version, the lilac
flowers on top the latest (`SprigMark` in `ui/brand/icons.tsx`; `public/favicon.svg` on a dark tile and
`docs/logo.svg` with the wordmark draw the same shapes). Two colours from the plant instead of deltastic's red /
blue, so the tools are related but distinct: **sage green** (`--accent`: focus, tabs, the main button, charts, new
values) and **lilac** (`--lilac`: changes - the changed-cell tint `--changed-bg`, the markers of changed versions,
old values `--old`). Every shade is computed for its use (3:1 for marks, 4.5:1 for text on `--bg`, `--surface` and
`--changed-bg`, white text on `--accent-fill`) and axe checks them in both themes. The wordmark is a gradient of two
greens, leaf (`#60912d`) to pine (`#0a6c49`), mixed in OKLab - not sage to lilac: the two hues are almost
opposite, so their mix is grey in the middle (in OKLab) or passes through blue (in OKLCH). Errors stay red.
README screenshots: `npm run screenshots` (`e2e/readme.shot.ts`, the built-in example, against the production
build).

## Hosting & release

As in deltastic: GitHub Actions CI (lint, typecheck, unit tests, build with license check, e2e) on pushes to `main`,
`v*` tags and pull requests; actions pinned to a commit SHA; GitHub Pages (`fabelhaft-io.github.io/overthyme/`)
and the Docker image (`ghcr.io/fabelhaft-io/overthyme`, unprivileged nginx on port 8080) **only for a `v*` tag**.
The imprint, privacy policy and Ko-fi support link only in the official build (`OVERTHYME_OFFICIAL`, set in
`ci.yml` only when the repository is `fabelhaft-io/overthyme`). A new ghcr.io package starts private: make it
public after the first publish.

- `ci.yml` builds and tests exactly what Pages serves (`OVERTHYME_BASE=/overthyme/`). Deploying is opt-in: the
  repository variable `DEPLOY_PAGES=true`, and the `github-pages` environment must allow `v*` tags.
- `docker.yml` builds the image and runs the e2e tests against it (`OVERTHYME_E2E_SERVER=external`, port 4173),
  checks the `frame-ancestors` header (`docker/headers.conf`: what a `<meta>` CSP can't say), and publishes
  `linux/amd64` + `linux/arm64` with the version tags only for `v*`.
- Dependabot updates the pinned actions monthly (one grouped pull request); `FUNDING.yml` is the repository's
  Sponsor button (Ko-fi).
- Locally in Git Bash, `OVERTHYME_BASE=/overthyme/` is turned into a Windows path before Node sees it: set
  `MSYS_NO_PATHCONV=1` for such a run.

## Not now (roadmap)

- An **index** in the Origin Private File System (per file: key hash -> byte offsets), built in a first full scan,
  so later queries for other keys read only the matching lines.
- Keeping access to a folder across reloads (File System Access API handles in IndexedDB; Chromium only).
- Database sources (reading temporal tables directly): they need a server, so not in this app (principle 1) -
  exports of them work (see "History").
- A CLI on top of `core/`.

Not planned: **Excel** (`.xlsx`). Large exports are CSV anyway, and a spreadsheet saved as CSV works (README,
"Formats"); reading `.xlsx` would mean unzipping and a shared-strings table in memory, against the streaming scan.

## Naming

The project is called `overthyme` (lowercase in code, package names, URLs and images; "overthyme" in texts) - a pun
on "over time". Tagline: "How one record changed over time - across hundreds of files, or within one export. Perfect for CSV,
JSON and XML." Check
that `overthyme` is free on npm before publishing anything under it.
