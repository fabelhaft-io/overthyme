import { expect, test } from '@playwright/test';
import { chooseFiles, findHistory, snapshots, textFile } from './helpers.ts';

/** The history of a record: versions, what changed, and the options that decide how files are read. */

test('daily snapshots: equal days merge into versions, each with what changed', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(7));
  await findHistory(page, '4711');
  const history = page.getByTestId('history');
  await expect(history.getByRole('heading', { name: 'History of “4711”' })).toBeVisible();
  await expect(page.getByTestId('history-summary')).toHaveText('3 versions · 7 records in 7 files');
  await expect(history.getByRole('radio', { name: /Snapshots/ })).toBeChecked();
  const versions = page
    .getByTestId('timeline')
    .getByRole('listitem')
    .filter({ has: page.locator('.version-head') });
  await expect(versions).toHaveCount(3);
  await expect(versions.nth(0)).toContainText('2026-01-01T06:00:00Z – 2026-01-03T06:00:00Z · 3 files');
  await expect(versions.nth(0)).toContainText('first seen');
  await expect(versions.nth(1)).toContainText('price 12.50 → 13.00');
  await expect(versions.nth(2)).toContainText('stock 40 → 0');
  await expect(versions.nth(2)).toContainText('2026-01-06.csv, line 13');
});

test('a record missing from some snapshots is gone and back again', async ({ page }) => {
  await page.goto('./');
  const files = snapshots(4);
  files[2] = textFile('2026-01-03.csv', 'sku,name,price,stock,updated_at\n1,a,1,1,2026-01-03T06:00:00Z\n');
  await chooseFiles(page, files);
  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toHaveText('2 versions · 3 records in 3 files of 4');
  const timeline = page.getByTestId('timeline');
  await expect(timeline).toContainText('gone');
  await expect(timeline).toContainText('back again');
});

test('change logs: records are ordered by their timestamp, and options change the versions', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, [
    textFile(
      'log-a.csv',
      ['id;status;note;changed', '7;new;x;14.03.2026 08:00', '7;open;y;15.03.2026 09:30', '8;new;z;15.03.2026'].join(
        '\n',
      ),
    ),
    textFile('log-b.csv', ['id;status;note;changed', '7;OPEN;y;13.03.2026 10:00', '7;closed;y;16.03.2026'].join('\n')),
  ]);
  await page.getByLabel('Key column').selectOption('id');
  await page.getByLabel('Timestamp column').selectOption('changed');
  await findHistory(page, '7');
  const history = page.getByTestId('history');
  await expect(history.getByRole('radio', { name: /Change log/ })).toBeChecked();
  await expect(history.getByLabel('Timestamp format')).toContainText('detected: day.month.year');
  const timeline = page.getByTestId('timeline');
  // 13.03. (file b) comes first
  await expect(timeline.getByRole('listitem').first()).toContainText('13.03.2026 10:00');
  await expect(page.getByTestId('history-summary')).toHaveText('4 versions · 4 records in 2 files');

  await history.getByLabel('Ignore case').check();
  await expect(page.getByTestId('history-summary')).toHaveText('4 versions · 4 records in 2 files');
  await history.getByText('Ignore columns').click();
  await history.getByRole('checkbox', { name: 'note' }).check();
  // OPEN (13.) / new (14.) / open (15.) / closed (16.): with case ignored and note ignored, still 4 changes of status
  await expect(timeline).toContainText('status OPEN → new');
  await expect(timeline).not.toContainText('note');
});

test('several key values: one history each', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(3));
  await findHistory(page, '4711\n4700\n9999');
  const history = page.getByTestId('history');
  await expect(history.getByRole('heading')).toHaveText('History of “4711”');
  await history.getByRole('combobox', { name: 'Record', exact: true }).selectOption({ label: '9999 (0 records)' });
  await expect(page.getByTestId('history-summary')).toContainText('No record with sku = “9999” was found');
  await history.getByRole('combobox', { name: 'Record', exact: true }).selectOption({ label: '4700 (3 records)' });
  await expect(page.getByTestId('history-summary')).toHaveText('1 version · 3 records in 3 files');
});
