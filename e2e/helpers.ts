import type { Page } from '@playwright/test';

/**
 * Whether the build under test is the official one (with the imprint and privacy policy): set
 * `OVERTHYME_OFFICIAL` the same as for the build, as CI does.
 */
export const OFFICIAL = process.env.OVERTHYME_OFFICIAL === 'true';

/** A file for a file input. */
export interface InputFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export function textFile(name: string, text: string): InputFile {
  return { name, mimeType: 'text/plain', buffer: Buffer.from(text) };
}

/** Synthetic daily snapshots: `days` CSV files of a few articles; article 4711 changes on some days. */
export function snapshots(days: number, articles = 20): InputFile[] {
  return Array.from({ length: days }, (_, day) => {
    const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
    const rows = ['sku,name,price,stock,updated_at'];
    for (let sku = 4700; sku < 4700 + articles; sku++) {
      const price = sku === 4711 ? (day < 3 ? '12.50' : '13.00') : '5.00';
      const stock = sku === 4711 ? (day >= 5 ? 0 : 40) : 10;
      rows.push(`${sku},Article ${sku},${price},${stock},${date}T06:00:00Z`);
    }
    return textFile(`${date}.csv`, rows.join('\n') + '\n');
  });
}

/** Chooses files to search (the hidden "Files to search" input). */
export async function chooseFiles(page: Page, files: InputFile[]): Promise<void> {
  await page.getByLabel('Files to search', { exact: true }).setInputFiles(files);
}

/** Fills in a key value and starts the search; waits until it is over. */
export async function findHistory(page: Page, value: string): Promise<void> {
  await page.getByLabel('Key value').fill(value);
  await page.getByRole('button', { name: 'Find history' }).click();
  await page
    .getByTestId('scan-progress')
    .getByText(/^(Searched|Stopped|Cancelled)/)
    .waitFor();
}
