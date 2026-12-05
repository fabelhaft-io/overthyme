# overthyme

**How one record changed over time - across hundreds of files, in your browser.**

Drop in a folder of exports - a year of daily snapshots, a pile of change logs - name the record you care about
(a key column and its value, say `sku = 4711`) and a timestamp column, and overthyme shows that record's complete
history: every version, and what changed from one to the next.

```
sku 4711                                     365 files, 1 match each, 4 versions
2026-01-02  first seen        price 12.50   stock 40   status active
2026-03-14  price 12.50 -> 13.00, stock 40 -> 0
2026-03-15  stock 0 -> 25
2026-09-30  status active -> archived
```

> **Status: in planning.** Nothing to run yet - see [CLAUDE.md](CLAUDE.md) for the design. overthyme is a sibling of
> [deltastic](https://github.com/fabelhaft-io/deltastic), which compares two files; overthyme follows one record
> through many.

## Why

Comparing two files tells you what changed between two days. The question "when did this article's price change,
and what was it before?" needs all the days in between - usually hundreds of files, each far too large to open in
Excel or a text editor. overthyme reads them all, keeps only the rows of the record you asked for, and puts them in
order.

## Your files never leave your machine

Like deltastic, overthyme runs entirely in your browser: reading, searching and comparing happen on your machine,
and there is no server that receives your files - not even on the hosted version, which is the same app you can run
locally. The page will ship a Content Security Policy that forbids sending data anywhere (`connect-src 'none'`) and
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

## Planned formats

| Format                                   | Records are                          |
| ---------------------------------------- | ------------------------------------ |
| CSV / TSV                                | rows; key and timestamp are columns  |
| JSON Lines                               | one object per line                  |
| JSON (one large array per file)          | the array's elements                 |
| gzip-compressed files of the above       | unpacked while reading               |

Files can be **snapshots** (every file holds the full data set of one moment; a file without the record means it
was absent then) or **change logs** (a file holds only what changed). Without a timestamp column, the order of
the files is used.

## Getting started

Once the first version is released:

- **Hosted** at <https://fabelhaft-io.github.io/overthyme/>
- **Locally**: `git clone https://github.com/fabelhaft-io/overthyme.git && cd overthyme && npm install && npm run dev`
  (requires [Node.js](https://nodejs.org/), current LTS)
- **Docker**: `docker run --rm -p 8080:8080 ghcr.io/fabelhaft-io/overthyme`

overthyme is free and open source. If it saves you time, you can
[buy me a coffee on Ko-fi](https://ko-fi.com/lucasbrandenburg) ☕

## Contributing

Issues and pull requests are welcome. Architecture, conventions and design decisions are described in
[CLAUDE.md](CLAUDE.md). Test data must be synthetic: never commit real customer or company data.

## License

[Apache License 2.0](LICENSE) - see also [NOTICE](NOTICE). The license grants no rights to the name
"overthyme": forks are welcome, but please give them their own name.
