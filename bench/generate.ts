/**
 * Synthetic exports for the benchmarks and tests (CLAUDE.md, principle 6: never real data): daily snapshots of an
 * article list, written to bench/out/ (git-ignored).
 *
 *   node bench/generate.ts [--files 8] [--mib 1024] [--format csv|jsonl|json|xml] [--quoted] [--gzip] [--out bench/out/x]
 *
 * Every file is one day (`2026-01-01.csv`, ...) with the same articles (sku 1, 2, 3, ... - as many as fit), whose
 * price and stock change now and then. Article 4711 changes on a few days, so its history is known. `--quoted`
 * quotes the names and puts a line break into every 50th - the slow path of the CSV scan. `json` writes one
 * pretty-printed array per file (two spaces, as most exporters do), `xml` an `<article>` element per article (its
 * id as an attribute, the other values as child elements) in an `<articles>` root, indented the same way.
 */
import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

export interface GenerateOptions {
  files: number;
  bytesPerFile: number;
  format: 'csv' | 'jsonl' | 'json' | 'xml';
  quoted: boolean;
  gzip: boolean;
  out: string;
}

const WORDS = ['Mug', 'Cup', 'Plate', 'Bowl', 'Glass', 'Jug', 'Tray', 'Vase', 'Lamp', 'Clock', 'Frame', 'Chair'];
const STATUS = ['active', 'active', 'active', 'archived'];

/** The day of file `index` (0 = 2026-01-01), as an ISO date. */
export function dayOf(index: number): string {
  return new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
}

/** Article `sku` on day `day`: deterministic, with a price / stock that changes on some days. */
export function article(sku: number, day: number) {
  const step = sku === 4711 ? [0, 0, 1, 1, 1, 2, 2, 2, 2, 3][Math.min(day, 9)] : (sku * 7 + day) % 11 === 0 ? 1 : 0;
  return {
    sku,
    name: `${WORDS[sku % WORDS.length]} ${sku}`,
    price: (5 + (sku % 50) + (step ?? 0) * 0.5).toFixed(2),
    stock: (sku * 13 + (step ?? 0) * 7) % 100,
    status: sku === 4711 && day >= 5 ? 'archived' : (STATUS[sku % STATUS.length] as string),
    updated: `${dayOf(day)}T06:00:00Z`,
  };
}

function line(sku: number, day: number, options: GenerateOptions): string {
  const a = article(sku, day);
  if (options.format === 'xml') {
    const fields = {
      sku: a.sku,
      name: a.name,
      price: a.price,
      stock: a.stock,
      status: a.status,
      updated_at: a.updated,
    };
    const children = Object.entries(fields).map(([name, value]) => `    <${name}>${value}</${name}>\n`);
    return `  <article id="${sku}">\n${children.join('')}  </article>\n`;
  }
  if (options.format !== 'csv') {
    const record = {
      sku: String(a.sku),
      name: a.name,
      price: Number(a.price),
      stock: a.stock,
      status: a.status,
      updated_at: a.updated,
    };
    if (options.format === 'json') {
      return `${sku === 1 ? '' : ',\n'}${JSON.stringify(record, null, 2).replace(/^/gm, '  ')}`;
    }
    return `${JSON.stringify(record)}\n`;
  }
  const name = options.quoted ? (sku % 50 === 0 ? `"${a.name}\nsecond line"` : `"${a.name}"`) : a.name;
  return `${a.sku},${name},${a.price},${a.stock},${a.status},${a.updated}\n`;
}

/** The lines of one file, about `bytes` long. */
function* fileLines(day: number, options: GenerateOptions): Generator<string> {
  let written = 0;
  if (options.format !== 'jsonl') {
    const header = {
      csv: 'sku,name,price,stock,status,updated_at\n',
      json: '[\n',
      xml: '<?xml version="1.0" encoding="UTF-8"?>\n<articles>\n',
    }[options.format];
    written += header.length;
    yield header;
  }
  let batch = '';
  for (let sku = 1; written < options.bytesPerFile; sku++) {
    const text = line(sku, day, options);
    written += text.length;
    batch += text;
    if (batch.length > 1 << 16) {
      yield batch;
      batch = '';
    }
  }
  if (options.format === 'json') {
    batch += '\n]\n';
  } else if (options.format === 'xml') {
    batch += '</articles>\n';
  }
  if (batch !== '') {
    yield batch;
  }
}

export async function generate(options: GenerateOptions): Promise<string[]> {
  mkdirSync(options.out, { recursive: true });
  const paths: string[] = [];
  for (let day = 0; day < options.files; day++) {
    const path = join(options.out, `${dayOf(day)}.${options.format}${options.gzip ? '.gz' : ''}`);
    const source = Readable.from(fileLines(day, options));
    await (options.gzip
      ? pipeline(source, createGzip({ level: 1 }), createWriteStream(path))
      : pipeline(source, createWriteStream(path)));
    paths.push(path);
  }
  return paths;
}

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
}

if (process.argv[1]?.endsWith('generate.ts')) {
  const options: GenerateOptions = {
    files: Number(argument('files', '8')),
    bytesPerFile: Number(argument('mib', '1024')) * (1 << 20),
    format: (['jsonl', 'json', 'xml'] as const).find((format) => format === argument('format', 'csv')) ?? 'csv',
    quoted: process.argv.includes('--quoted'),
    gzip: process.argv.includes('--gzip'),
    out: argument('out', 'bench/out/data'),
  };
  const started = performance.now();
  const paths = await generate(options);
  console.log(`${paths.length} files in ${options.out}, ${((performance.now() - started) / 1000).toFixed(1)} s`);
}
