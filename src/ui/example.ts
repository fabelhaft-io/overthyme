import { toEntries, type FileEntry } from './files.ts';

/**
 * "Try an example": a synthetic file set made in the browser (nothing is shipped or fetched) - 120 daily stock
 * snapshots of a small shop, semicolon-separated like many German exports. Article 4711 changes its stock and
 * price, is sold out and gone for a while, comes back at a new price and is discontinued in the end; the other
 * articles change now and then, so they are realistic noise.
 */

export const EXAMPLE_KEY = '4711';
const DAYS = 120;
const ARTICLES = 240;

/** A small deterministic random generator (mulberry32), so the example is the same every time. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ['Garden thyme', 'Lemon balm', 'Sage', 'Rosemary', 'Lovage', 'Chives', 'Tarragon', 'Oregano'];

/** Article 4711 on a day (ISO date): null while it isn't in the shop's export. */
function article4711(date: string): string[] | null {
  if (date >= '2026-03-02' && date < '2026-03-12') {
    return null;
  }
  const price = date < '2026-02-10' ? '2,49' : date < '2026-03-12' ? '2,79' : '2,99';
  const stock = date < '2026-02-03' ? '40' : date < '2026-02-20' ? '12' : date < '2026-03-02' ? '0' : '60';
  const status = date < '2026-04-20' ? 'active' : 'discontinued';
  return ['4711', 'Garden thyme, 50 g', price, stock, status];
}

export function exampleEntries(): FileEntry[] {
  const next = random(4711);
  const articles = Array.from({ length: ARTICLES }, (_, index) => ({
    sku: String(4600 + index * 3 + (index % 2)),
    name: `${NAMES[index % NAMES.length]}, ${[10, 25, 50, 100][index % 4]} g`,
    price: 1.49 + Math.floor(next() * 300) / 100,
    stock: Math.floor(next() * 80),
  })).filter((article) => article.sku !== EXAMPLE_KEY);
  const files: { file: File; path: string }[] = [];
  for (let day = 0; day < DAYS; day++) {
    const time = Date.UTC(2026, 0, 1 + day, 5, 30);
    const date = new Date(time).toISOString().slice(0, 10);
    const rows = ['sku;name;price;stock;status;exported_at'];
    const exported = `${date} 05:30`;
    articles.forEach((article, index) => {
      if (next() < 0.03) {
        article.stock = Math.floor(next() * 80);
      }
      if (next() < 0.005) {
        article.price = Math.round((article.price + 0.2) * 100) / 100;
      }
      rows.push(
        [article.sku, article.name, article.price.toFixed(2).replace('.', ','), article.stock, 'active', exported].join(
          ';',
        ),
      );
      if (index === 40) {
        const special = article4711(date);
        if (special) {
          rows.push([...special, exported].join(';'));
        }
      }
    });
    const name = `stock_${date}.csv`;
    files.push({ file: new File([rows.join('\r\n') + '\r\n'], name, { lastModified: time }), path: name });
  }
  return toEntries(files);
}
