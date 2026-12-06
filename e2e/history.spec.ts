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

test('the list of files is sorted with buttons and arranged by dragging or with the arrows', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(7));
  const panel = page.getByTestId('files-panel');
  await panel.getByText('Show the files').click();
  for (const name of [
    'Include all',
    'Leave all out',
    'Sort by name',
    'Sort by date in name',
    'Sort by modification date',
  ]) {
    await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
  }
  // known only after a search
  await expect(panel.getByRole('button', { name: 'Sort by first record' })).toHaveCount(0);
  await findHistory(page, '4711');
  const summary = page.getByTestId('history-summary');
  const rows = panel.getByRole('list', { name: 'Files in order' }).getByRole('listitem');
  await expect(summary).toHaveText('3 versions · 7 records in 7 files');
  await expect(page.getByTestId('order-hint')).toContainText('in the order of the list of files');

  // a day with the new price before one with the old: two more versions, without a new search
  const up = panel.getByRole('button', { name: 'Move 2026-01-04.csv up' });
  await up.click();
  await expect(summary).toHaveText('5 versions · 7 records in 7 files');
  await expect(rows.nth(2)).toContainText('2026-01-04.csv');
  await expect(up).toBeFocused();
  await expect(panel.getByRole('button', { name: 'Move 2026-01-01.csv up' })).toBeDisabled();
  await expect(page.getByTestId('scan-progress')).toContainText('Searched');

  await panel.getByRole('button', { name: 'Sort by name' }).click();
  await expect(summary).toHaveText('3 versions · 7 records in 7 files');
  await expect(rows.nth(2)).toContainText('2026-01-03.csv');

  // the last day dragged above the first
  await rows.nth(6).dragTo(rows.nth(0), { targetPosition: { x: 60, y: 2 } });
  await expect(rows.first()).toContainText('2026-01-07.csv');
  await expect(rows.nth(1)).toContainText('2026-01-01.csv');
  await expect(summary).toHaveText('4 versions · 7 records in 7 files');
  // dragged below a row
  const box = await rows.nth(1).boundingBox();
  await rows.nth(0).dragTo(rows.nth(1), { targetPosition: { x: 60, y: (box?.height ?? 20) - 2 } });
  await expect(rows.nth(0)).toContainText('2026-01-01.csv');
  await expect(rows.nth(1)).toContainText('2026-01-07.csv');

  // the timestamps of the files' first records put the days back in order
  await panel.getByRole('button', { name: 'Sort by first record' }).click();
  await expect(rows.nth(1)).toContainText('2026-01-02.csv');
  await expect(summary).toHaveText('3 versions · 7 records in 7 files');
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

test('the version table marks changed cells, and n / p step through the versions', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(7));
  await findHistory(page, '4711');
  await page.getByRole('tab', { name: 'Table' }).click();
  const table = page.getByTestId('version-table');
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.locator('td.changed')).toHaveText(['changed from 12.50 to 13.00', 'changed from 40 to 0']);

  await page.getByRole('button', { name: 'Newest first' }).click();
  await expect(table.getByRole('row').nth(1)).toContainText('changed from 40 to 0');
  await page.keyboard.press('n');
  await expect(table.locator('tr[aria-current="true"]')).toContainText('2026-01-06');
  await page.keyboard.press('n');
  await expect(table.locator('tr[aria-current="true"]')).toContainText('2026-01-04');

  await page.getByRole('tab', { name: 'Timeline' }).click();
  await page.getByRole('button', { name: 'Oldest first' }).click();
  await page.keyboard.press('p');
  const current = page.getByTestId('timeline').locator('li[aria-current="true"]');
  await expect(current).toContainText('first seen');
  await expect(current).toBeFocused();
});

test('the files and the history are still there after a visit to the licenses page', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(7));
  await findHistory(page, '4711');
  await page.getByRole('tab', { name: 'Table' }).click();
  await page.getByRole('button', { name: 'Newest first' }).click();
  await page.keyboard.press('n');
  const table = page.getByTestId('version-table');
  await expect(table.locator('tr[aria-current="true"]')).toContainText('2026-01-06');

  await page.getByRole('contentinfo').getByRole('link', { name: 'Licenses', exact: true }).click();
  await expect(page.getByTestId('history')).toBeHidden();
  // n / p don't step through the hidden history
  await page.keyboard.press('n');
  await page.goBack();
  await expect(page.getByTestId('history-summary')).toHaveText('3 versions · 7 records in 7 files');
  await expect(page.getByTestId('files-panel')).toContainText('7 files');
  await expect(table.locator('tr[aria-current="true"]')).toContainText('2026-01-06');
});

test('tabs switch with the arrow keys', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(3));
  await findHistory(page, '4711');
  await page.getByRole('tab', { name: 'Timeline' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Table' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Table' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(page.getByTestId('records')).toBeVisible();
});

test('field history: a step chart for numbers, and every value with when it held', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(7));
  await findHistory(page, '4711');
  await page.getByRole('tab', { name: 'Field history' }).click();
  const view = page.getByTestId('field-history');
  // price and stock change once each: the first of them
  await expect(view.getByRole('combobox', { name: 'Field' })).toHaveValue('price');
  await expect(view.getByRole('img')).toHaveAttribute('aria-label', /price over time.*from 12\.5 to 13/);
  await expect(page.getByTestId('field-values').getByRole('row')).toHaveCount(3);
  await view.getByRole('combobox', { name: 'Field' }).selectOption('name');
  await expect(view.getByRole('img')).toHaveCount(0);
  await expect(view).toContainText('Not all values are numbers');
});

test('exports versions and records as CSV and JSON', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, snapshots(4));
  await findHistory(page, '4711');
  const save = async (name: string) => {
    await page.getByText('Export', { exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name }).click();
    const file = await download;
    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
    }
    return { name: file.suggestedFilename(), text: Buffer.concat(chunks).toString('utf8') };
  };
  const versions = await save('Versions as CSV');
  expect(versions.name).toBe('overthyme-4711-versions.csv');
  expect(versions.text.split('\r\n')[0]).toBe(
    '﻿version,kind,from,to,files,source,sku,name,price,stock,updated_at,changes',
  );
  expect(versions.text).toContain('price: 12.50 -> 13.00');
  const records = await save('Records as JSON');
  expect(records.name).toBe('overthyme-4711-records.json');
  expect((JSON.parse(records.text) as { records: unknown[] }).records).toHaveLength(4);
});

test('"Try an example" makes files in the browser and shows the history of 4711', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(page.getByTestId('files-panel')).toContainText('120 files');
  await page
    .getByTestId('scan-progress')
    .getByText(/^Searched/)
    .waitFor();
  await expect(page.getByTestId('history-summary')).toHaveText('6 versions · 110 records in 110 files of 120');
  const timeline = page.getByTestId('timeline');
  await expect(timeline).toContainText('stock 40 → 12');
  await expect(timeline).toContainText('price 2,49 → 2,79');
  await expect(timeline).toContainText('gone');
  await expect(timeline).toContainText('status active → discontinued');
});

test('"Try a temporal table": one export with periods and a JSON column', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try a temporal table' }).click();
  await expect(page.getByTestId('files-panel')).toContainText('1 file');
  await page
    .getByTestId('scan-progress')
    .getByText(/^Searched/)
    .waitFor();
  const options = page.getByTestId('history-options');
  await expect(options.getByRole('radio', { name: /Change log/ })).toBeChecked();
  await expect(options.getByLabel('Valid until (temporal tables)')).toHaveValue('ValidTo');
  await expect(options.getByLabel('Compare JSON in columns field by field')).toBeChecked();
  // the update that changed nothing makes no version
  await expect(page.getByTestId('history-summary')).toHaveText('6 versions · 7 records in 1 file');
  const timeline = page.getByTestId('timeline');
  await expect(timeline).toContainText('Data.stock 40 → 12');
  await expect(timeline).toContainText('Data.price 2.49 → 2.79');
  await expect(timeline).toContainText('gone');
  await expect(timeline).toContainText('2026-03-02 06:00:00.0000000');
  await expect(timeline).toContainText('back again');
  await expect(timeline).toContainText('Data.suppliers[0].lead_days 5 → 7');
  await expect(timeline).toContainText('Data.status active → discontinued');
  await expect(timeline).not.toContainText('ValidTo');

  // the JSON as one text: one long change instead
  await options.getByLabel('Compare JSON in columns field by field').uncheck();
  await expect(timeline).toContainText('Data {');
  // without the period end, the deletion goes unseen
  await options.getByLabel('Valid until (temporal tables)').selectOption('');
  await expect(timeline).not.toContainText('gone');
});

test('a PostgreSQL temporal_tables export: zones of hours only, an open period as an empty end', async ({ page }) => {
  await page.goto('./');
  await chooseFiles(page, [
    textFile(
      'articles_history.csv',
      [
        'id,price,valid_from,valid_to',
        '4711,2.99,2026-03-12 07:30:00.25+01,',
        '4711,2.49,2026-01-05 08:00:00+01,2026-02-10 09:00:00.5+01',
        '4711,2.79,2026-02-10 09:00:00.5+01,2026-03-02 06:00:00+01',
      ].join('\n') + '\n',
    ),
  ]);
  await expect(page.getByRole('combobox', { name: 'Timestamp column' })).toHaveValue('valid_from');
  await findHistory(page, '4711');
  await expect(page.getByTestId('history-summary')).toHaveText('3 versions · 3 records in 1 file');
  const timeline = page.getByTestId('timeline');
  await expect(timeline).toContainText('price 2.49 → 2.79');
  await expect(timeline).toContainText('gone');
  await expect(timeline).toContainText('back again');
  await expect(timeline).toContainText('price 2.79 → 2.99');
});

test('while the search runs, the history found so far is shown as provisional', async ({ page }) => {
  await page.goto('./');
  // one large file, so the search takes a moment
  const rows = Array.from({ length: 400_000 }, (_, index) => `${index},Article ${index},5.00`).join('\n');
  await chooseFiles(page, [
    textFile('a.csv', 'sku,name,price\n4711,Mug,1\n'),
    textFile('b.csv', `sku,name,price\n${rows}\n`),
  ]);
  await page.getByLabel('Key value').fill('4711');
  await page.getByRole('button', { name: 'Find history' }).click();
  await expect(page.getByTestId('provisional')).toBeVisible();
  await page
    .getByTestId('scan-progress')
    .getByText(/^Searched/)
    .waitFor();
  await expect(page.getByTestId('provisional')).toBeHidden();
  await expect(page.getByTestId('history-summary')).toContainText('2 records in 2 files');
});
