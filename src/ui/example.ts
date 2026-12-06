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

/**
 * "Try a temporal table": one export of a SQL Server system-versioned table (`SELECT ... FOR SYSTEM_TIME ALL`),
 * the current rows first and the history after them, as SQL Server returns them - comma-separated, with the
 * period columns `ValidFrom` / `ValidTo` (`datetime2(7)`, the open end 9999-12-31 23:59:59.9999999) and the raw
 * data in a JSON column. Article 4711 changes inside the JSON (price, stock, tags, a supplier's lead time), is
 * deleted for ten days and inserted again, gets an update that changes nothing, and is discontinued in the end.
 */
export function temporalExampleEntries(): FileEntry[] {
  const next = random(1707);
  const OPEN = '9999-12-31 23:59:59.9999999';
  const at = (day: number, minutes: number) =>
    `${new Date(Date.UTC(2026, 0, 1 + day, 0, minutes)).toISOString().slice(0, 19).replace('T', ' ')}.0000000`;
  const csv = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  const current: string[] = [];
  const history: string[] = [];
  const row = (id: string, name: string, data: object, from: string, to: string) =>
    [id, csv(name), csv(JSON.stringify(data)), from, to].join(',');

  // article 4711: [from, to, data]; `price` as written by SQL Server (two decimals)
  const thyme = (price: string, stock: number, tags: string[], lead: number, status = 'active') => ({
    price: Number(price),
    currency: 'EUR',
    stock,
    status,
    tags,
    dimensions: { weight_g: 50, height_cm: 12 },
    suppliers: [{ id: 'S-12', lead_days: lead }],
  });
  const versions: [string, string, object][] = [
    [at(4, 480), at(33, 852), thyme('2.49', 40, ['herb'], 5)],
    [at(33, 852), at(40, 540), thyme('2.49', 12, ['herb'], 5)],
    [at(40, 540), at(50, 1065), thyme('2.79', 12, ['herb'], 5)],
    [at(50, 1065), at(60, 360), thyme('2.79', 0, ['herb'], 5)],
    // deleted on day 60, inserted again on day 70
    [at(70, 450), at(90, 600), thyme('2.99', 60, ['herb', 'organic'], 7)],
    // an UPDATE that set the same values: a new history row, nothing changed
    [at(90, 600), at(109, 900), thyme('2.99', 60, ['herb', 'organic'], 7)],
    [at(109, 900), OPEN, thyme('2.99', 60, ['herb', 'organic'], 7, 'discontinued')],
  ];
  for (const [from, to, data] of versions) {
    (to === OPEN ? current : history).push(row(EXAMPLE_KEY, 'Garden thyme, 50 g', data, from, to));
  }

  for (let index = 0; index < ARTICLES; index++) {
    const id = String(4600 + index * 3 + (index % 2));
    if (id === EXAMPLE_KEY) {
      continue;
    }
    const name = `${NAMES[index % NAMES.length]}, ${[10, 25, 50, 100][index % 4]} g`;
    let price = 1.49 + Math.floor(next() * 300) / 100;
    let stock = Math.floor(next() * 80);
    let day = Math.floor(next() * 20);
    let minutes = Math.floor(next() * 1440);
    const changes = 1 + Math.floor(next() * 5);
    for (let change = 0; change <= changes; change++) {
      const data = {
        price: Number(price.toFixed(2)),
        currency: 'EUR',
        stock,
        status: 'active',
        tags: index % 3 === 0 ? ['herb', 'organic'] : ['herb'],
        dimensions: { weight_g: [10, 25, 50, 100][index % 4], height_cm: 8 + (index % 7) },
        suppliers: [{ id: `S-${10 + (index % 9)}`, lead_days: 3 + (index % 6) }],
      };
      const from = at(day, minutes);
      day += 3 + Math.floor(next() * 20);
      minutes = Math.floor(next() * 1440);
      const last = change === changes || day > 115;
      (last ? current : history).push(row(id, name, data, from, last ? OPEN : at(day, minutes)));
      if (last) {
        break;
      }
      if (next() < 0.6) {
        stock = Math.floor(next() * 80);
      } else {
        price = Math.round((price + 0.2) * 100) / 100;
      }
    }
  }
  const text = ['ProductId,Name,Data,ValidFrom,ValidTo', ...current, ...history].join('\r\n') + '\r\n';
  const name = 'products_history.csv';
  return [{ file: new File([text], name, { lastModified: Date.UTC(2026, 3, 30, 12) }), path: name, included: true }];
}
