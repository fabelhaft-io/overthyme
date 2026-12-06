# <img src="docs/logo.svg" alt="overthyme" width="280" height="56">

**How one record changed over time - across hundreds of files, or within one export, locally in your browser. Perfect for CSV, JSON and XML.**

Drop in a folder of exports - a year of daily snapshots, a pile of change logs, or one export of a temporal table -
name the record you care about (a key column and its value, say `sku = 4711`) and a timestamp column, and overthyme
shows that record's complete history: every version, and what changed from one to the next.

overthyme is free and open source. If it saves you time, you can [buy me a coffee on Ko-fi](https://ko-fi.com/lucasbrandenburg) ☕

You don't need to install anything, just open the [hosted version](https://fabelhaft-io.github.io/overthyme/) in your browser.

```
sku 4711                                     365 files, 1 match each, 4 versions
2026-01-02  first seen        price 12.50   stock 40   status active
2026-03-14  price 12.50 -> 13.00, stock 40 -> 0
2026-03-15  stock 0 -> 25
2026-09-30  status active -> archived
```

> **Status: ready for its first release (0.1.0), not published yet** - run it locally (see
> [Getting started](#getting-started)) and press **Try an example**. overthyme is a sibling of
> [deltastic](https://github.com/fabelhaft-io/deltastic), which compares two files; overthyme follows one record
> through many.

![The history of article 4711 over 120 daily snapshots as a timeline: first seen, stock and price changes, gone for ten days, back at a new price, discontinued](docs/screenshots/timeline.png)

Every version also in a table, with the changed cells marked, and one field over time as a step chart:

![The versions of article 4711 as a table, one column per field, the changed cells highlighted](docs/screenshots/table.png)

![The price of article 4711 over time as a step chart, with a gap where the article was missing, and every value with when it held](docs/screenshots/field.png)

The screenshots show the built-in example: 120 daily stock snapshots, made up in the browser.

## Why

Comparing two files tells you what changed between two days. The question "when did this article's price change,
and what was it before?" needs all the days in between - usually hundreds of files, each far too large to open in
Excel or a text editor. overthyme reads them all, keeps only the rows of the record you asked for, and puts them in
order.

## Your files never leave your machine

Like deltastic, overthyme runs entirely in your browser: reading, searching and comparing happen on your machine,
and there is no server that receives your files - not even on the hosted version, which is the same app you can run
locally. The page ships a Content Security Policy that forbids sending data anywhere (`connect-src 'none'`) and
loads nothing but the app's own files, so this can be verified in the browser's developer tools instead of taken on
trust. No tracking, no analytics.

## How it handles hundreds of gigabytes

Your files are never loaded as a whole. The browser reads them from disk in chunks, several files at once in
background threads, and searches each chunk for the bytes of the key value. Only the few lines that contain it are
parsed, and only matching records are kept - so memory grows with the history you asked for, not with the size of
the files. What limits the speed is how fast your disk delivers the files.

Expected time for 365 files of 1 GB each - the scan itself reaches ~1.5 GB/s on a desktop with 8 cores (measured
in Chromium), so mostly the disk sets the pace:

| Where the files are          | Duration       |
| ---------------------------- | -------------- |
| local NVMe SSD               | ~4 minutes with 8 cores, ~9 with 4 |
| SATA SSD                     | ~12 minutes    |
| hard disk                    | ~40 minutes    |
| network share over 1 Gbit/s  | ~1 hour        |

## Formats

| Format                                   | Records are                          |
| ---------------------------------------- | ------------------------------------ |
| CSV / TSV                                | rows; key and timestamp are columns  |
| JSON Lines                               | one object per line                  |
| JSON (one large array per file)          | the array's objects - also inside a wrapper like `{"items": [...]}` |
| XML                                      | the element that repeats, like `<item>` in `<items>`, at any depth  |
| gzip-compressed files of the above       | unpacked while reading               |

Excel files aren't read: save them as CSV (large exports usually are CSV anyway).

Files can be **snapshots** (every file holds the full data set of one moment; a file without the record means it
was absent then) or **change logs** (a file holds only what changed) - overthyme guesses which, and you can switch.
Snapshots are read in the order of the files: sorted by name, by the date in the name, by modification date or by
the timestamp of their first record - or arranged by hand, by dragging. Change logs are ordered by their timestamp
column (by the order of the files without one). Key and timestamp of JSON records are paths like
`item.sku`; numbers keep the digits they have in the file (`12.50` stays `12.50`). XML records are read the same
way: child elements are paths (`supplier.name`), attributes have an `@` (`@id`, `price.@currency`), and a repeated
element is numbered from its second occurrence (`tag`, `tag[2]`).

**Temporal tables** work from a single export (SQL Server: `SELECT ... FOR SYSTEM_TIME ALL` as CSV or JSON;
PostgreSQL's `temporal_tables`: the table and its history table, with `lower(sys_period) AS valid_from` and
`upper(sys_period) AS valid_to`): the start of the period (`ValidFrom`, `SysStartTime`) orders the rows, its end (`ValidTo`, `SysEndTime`) shows when a record was
deleted - and inserted again - and an update that changed nothing makes no new version. **Columns holding JSON** are
compared field by field (`Data.price`, `Data.suppliers[0].lead_days`), so a change deep in the raw data shows as
that one field and has its own field history. "Try a temporal table" on the start page shows both.

Each history can be exported - the versions or every record found - as CSV or JSON.

## Getting started

### Hosted

At <https://fabelhaft-io.github.io/overthyme/> - the same app as below, plus its imprint and privacy policy.

### Locally

Requires [Node.js](https://nodejs.org/) (current LTS).

```bash
git clone https://github.com/fabelhaft-io/overthyme.git
cd overthyme
npm install
npm run dev
```

Then open the URL printed in the terminal.

### Docker

An unprivileged nginx serving the build on port 8080:

```bash
docker run --rm -p 8080:8080 ghcr.io/fabelhaft-io/overthyme
```

For your own changes, build the image yourself:

```bash
docker build -t overthyme .
docker run --rm -p 8080:8080 overthyme
```

## Contributing

Issues and pull requests are welcome. Architecture, conventions and design decisions are described in
[CLAUDE.md](CLAUDE.md). Test data must be synthetic: never commit real customer or company data.

## License

[Apache License 2.0](LICENSE) - see also [NOTICE](NOTICE). The license grants no rights to the name
"overthyme": forks are welcome, but please give them their own name.
