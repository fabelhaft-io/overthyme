import { expect, test } from '@playwright/test';
import { chooseFiles, findHistory, snapshots, textFile } from './helpers.ts';

/** Searching files for a record: choosing files, the record form, the scan, problems. */

test('files are listed, columns come from the first file, and the record is found in every file', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(7));
  await expect(page.getByTestId('welcome')).toBeHidden();
  await expect(page.getByTestId('files-panel')).toContainText('7 files');
  // guessed from the column names
  await expect(page.getByLabel('Key column')).toHaveValue('sku');
  await expect(page.getByLabel('Timestamp column')).toHaveValue('updated_at');
  await expect(page.getByTestId('record-form')).toContainText('Columns from 2026-01-01.csv');

  await findHistory(page, '4711');
  await expect(page.getByTestId('scan-progress')).toContainText('7 of 7 files');
  await page.getByRole('tab', { name: 'Records found' }).click();
  await expect(page.getByTestId('records')).toContainText('7 records found');
  await expect(page.getByTestId('records-table').getByRole('row')).toHaveCount(8);
  await expect(page.locator('.app-header')).toHaveClass(/compact/);
});

test('files without a header row: columns by position, every row searched', async ({ page }) => {
  await page.goto('./');
  const day = (date: string, price: string) =>
    textFile(`${date}.csv`, `4700;Sage, 25 g;1,99;${date}\n4711;Garden thyme, 50 g;${price};${date}\n`);
  await chooseFiles(page, [day('2026-01-01', '2,49'), day('2026-01-02', '2,49'), day('2026-01-03', '2,79')]);
  const form = page.getByTestId('record-form');
  await expect(form.getByLabel('The first row holds the column names')).not.toBeChecked();
  await expect(page.getByLabel('Key column')).toHaveValue('Column 1');
  // no name says which column is the date: its values do
  await expect(page.getByLabel('Timestamp column')).toHaveValue('Column 4');
  await expect(page.getByLabel('Key column').locator('option').first()).toHaveText('Column 1 (e.g. 4700)');

  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toHaveText('2 versions · 3 records in 3 files');
  await expect(page.getByTestId('timeline')).toContainText('Column 3 2,49 → 2,79');
  // the first row counts as a record: 4700 is found too
  await page.getByLabel('Key value').fill('4700');
  await page.getByRole('button', { name: 'Find history' }).click();
  await expect(page.getByTestId('history-summary')).toHaveText('1 version · 3 records in 3 files');

  // said otherwise: the first row's values are the column names
  await form.getByLabel('The first row holds the column names').check();
  await expect(page.getByLabel('Key column')).toHaveValue('4700');
});

test('files can be left out, and a file without the key column is reported', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, [...snapshots(3), textFile('other.csv', 'id,name\n1,a\n')]);
  await page.getByText('Show the files', { exact: true }).click();
  await page.getByRole('checkbox', { name: '2026-01-02.csv' }).uncheck();
  await expect(page.getByTestId('files-panel')).toContainText('3 files');
  await expect(page.getByTestId('files-panel')).toContainText('(1 left out)');
  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toContainText('2 records in 2 files');
  await expect(page.getByTestId('problems')).toContainText('other.csv: no column "sku"');
});

test('the list of files is shown and hidden with a button, and "Clear" starts over', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(2));
  const panel = page.getByTestId('files-panel');
  const show = panel.getByRole('button', { name: 'Show the files' });
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  await expect(panel.getByRole('list', { name: 'Files in order' })).toBeHidden();
  await show.click();
  const hide = panel.getByRole('button', { name: 'Hide the files' });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('list', { name: 'Files in order' }).getByRole('listitem')).toHaveCount(2);
  await hide.click();
  await expect(panel.getByRole('list', { name: 'Files in order' })).toBeHidden();
  await findHistory(page, '4711');
  await panel.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByTestId('welcome')).toBeVisible();
  await expect(page.getByTestId('files-panel')).toHaveCount(0);
  await expect(page.getByTestId('history')).toHaveCount(0);
});

test('dropped files are searched like chosen ones', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('drop-zone').evaluate((zone) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['sku;x\n1;a\n4711;b\n'], 'a.csv'));
    transfer.items.add(new File(['sku;x\n4711;c\n'], 'b.csv'));
    zone.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  });
  await expect(page.getByTestId('files-panel')).toContainText('2 files');
  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toContainText('2 records in 2 files');
});

test('JSON Lines are searched by a path', async ({ page }) => {
  await page.goto('./');
  const line = (day: number, sku: string, price: number) =>
    JSON.stringify({ at: `2026-01-0${day}`, item: { sku, price } });
  await chooseFiles(page, [
    textFile('a.jsonl', [line(1, '4711', 1), line(1, '1', 2)].join('\n')),
    textFile('b.jsonl', [line(2, '4711', 1.5)].join('\n')),
  ]);
  await expect(page.getByLabel('Key column')).toHaveValue('item.sku');
  await expect(page.getByLabel('Timestamp column')).toHaveValue('at');
  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toHaveText('2 versions · 2 records in 2 files');
  await expect(page.getByTestId('timeline')).toContainText('item.price 1 → 1.5');
});

test('JSON arrays - pretty-printed, compact or in a wrapper, mixed with JSON Lines - are searched by a path', async ({
  page,
}) => {
  await page.goto('./');
  const record = (day: number, sku: string, price: string) =>
    `{"at": "2026-01-0${day}", "item": {"sku": "${sku}", "price": ${price}}, "note": "braces } in [ strings"}`;
  await chooseFiles(page, [
    textFile(
      '1.json',
      `[
  ${record(1, '1', '2')},
  ${record(1, '4711', '12.50')}
]
`,
    ),
    textFile('2.json', `{"exported": "2026-01-02", "items": [${record(2, '4711', '12.50')}, ${record(2, '2', '1')}]}`),
    textFile(
      '3.jsonl',
      `${record(3, '4711', '13.00')}
`,
    ),
  ]);
  await expect(page.getByLabel('Key column')).toHaveValue('item.sku');
  await expect(page.getByLabel('Timestamp column')).toHaveValue('at');
  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toHaveText('2 versions · 3 records in 3 files');
  // numbers as written: 12.50, not 12.5
  await expect(page.getByTestId('timeline')).toContainText('item.price 12.50 → 13.00');
});

test('XML records are found in each file - at any depth, with attributes, comments and CDATA', async ({ page }) => {
  await page.goto('./');
  const article = (day: number, id: string, price: string, name = 'Garden thyme &amp; sage') =>
    `<article id="${id}"><name>${name}</name><price currency="EUR">${price}</price>` +
    `<updated>2026-01-0${day}T06:00:00</updated></article>`;
  await chooseFiles(page, [
    textFile(
      '1.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<articles>
  ${article(1, '4700', '1.99')}
  ${article(1, '4711', '2.49')}
</articles>
`,
    ),
    textFile(
      '2.xml',
      `<export date="2026-01-02"><!-- ${article(2, '4711', '0.00')} --><articles>${article(2, '4711', '2.49')}${article(2, '4712', '5.00')}</articles></export>`,
    ),
    textFile(
      '3.xml',
      `<articles>
${article(3, '4711', '2.79', '<![CDATA[Garden thyme & sage]]>')}
<article id="1"><name/></article>
</articles>`,
    ),
    textFile('4.json', '[{"id": "4711"}]'),
  ]);
  await expect(page.getByLabel('Key column')).toHaveValue('@id');
  await expect(page.getByLabel('Timestamp column')).toHaveValue('updated');
  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toHaveText('2 versions · 3 records in 3 files of 4');
  await expect(page.getByTestId('timeline')).toContainText('price 2.49 → 2.79');
  await expect(page.getByTestId('problems')).toContainText('4.json: not an XML file');
});

test('a key value that matches too many records stops the search with a message', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, [textFile('many.csv', 'sku,x\n' + '1,a\n'.repeat(200_100))]);
  await findHistory(page, '1');
  await expect(page.getByTestId('scan-progress')).toContainText('Stopped after');
  await expect(page.getByTestId('problems')).toContainText('matched more than 200,000 records');
});

test('a file that is not CSV or JSON Lines is explained', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, [textFile('notes.txt', 'just some text\nwithout columns\nat all\n')]);
  await expect(page.getByRole('alert')).toContainText("notes.txt can't be searched: no CSV delimiter found");
  await expect(page.getByRole('button', { name: 'Find history' })).toBeDisabled();
});
