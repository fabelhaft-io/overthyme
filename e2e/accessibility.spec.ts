import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { chooseFiles, findHistory, OFFICIAL, snapshots, textFile } from './helpers.ts';

/**
 * Accessibility: axe (WCAG 2.1 A / AA) on every page and kind of result, in light and dark mode - contrast, names of
 * controls, roles. Keyboard use is tested with the views themselves.
 */

async function expectNoViolations(page: Page) {
  // colours are checked as they end up, not halfway through a transition (a button turning enabled)
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const found = results.violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.slice(0, 5).map((node) => `${node.target.join(' ')}: ${node.failureSummary ?? ''}`),
  }));
  expect(found).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test('the start page', async ({ page }) => {
      await page.goto('./');
      await expect(page.getByTestId('welcome')).toBeVisible();
      await expectNoViolations(page);
    });

    test('the files, the record form and the records found', async ({ page }) => {
      await page.goto('./');
      await chooseFiles(page, [...snapshots(3), textFile('other.csv', 'id,name\n1,a\n')]);
      await page.getByText('Show the files', { exact: true }).click();
      await expect(page.getByLabel('Key column')).toHaveValue('sku');
      await expectNoViolations(page);
      await findHistory(page, '4711');
      await expect(page.getByTestId('problems')).toBeVisible();
      await expectNoViolations(page);
    });

    test('every view of a history, and the export menu', async ({ page }) => {
      await page.goto('./');
      await chooseFiles(page, snapshots(7));
      await findHistory(page, '4711');
      for (const view of ['Timeline', 'Table', 'Field history', 'Records found']) {
        await page.getByRole('tab', { name: view }).click();
        await expectNoViolations(page);
      }
      await page.getByRole('tab', { name: 'Timeline' }).click();
      await page.keyboard.press('n');
      await page.getByText('Export', { exact: true }).click();
      await page.getByText('Ignore columns').click();
      await page.getByText('Show the files', { exact: true }).click();
      await page.getByRole('button', { name: 'Move 2026-01-02.csv up' }).click();
      await expectNoViolations(page);
    });

    test('a temporal table with a JSON column', async ({ page }) => {
      await page.goto('./');
      await page.getByRole('button', { name: 'Try a temporal table' }).click();
      await page
        .getByTestId('scan-progress')
        .getByText(/^Searched/)
        .waitFor();
      await page.getByText('Ignore columns').click();
      await expectNoViolations(page);
      await page.getByRole('tab', { name: 'Table' }).click();
      await expectNoViolations(page);
    });

    test('the start page and a history on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 740 });
      await page.goto('./');
      await expectNoViolations(page);
      await page.getByRole('button', { name: 'Try an example' }).click();
      await page
        .getByTestId('scan-progress')
        .getByText(/^Searched/)
        .waitFor();
      await expectNoViolations(page);
      await page.getByRole('tab', { name: 'Table' }).click();
      await page.getByText('Show the files', { exact: true }).click();
      await expectNoViolations(page);
    });

    for (const route of ['licenses', ...(OFFICIAL ? ['imprint', 'privacy'] : [])]) {
      test(`the ${route} page`, async ({ page }) => {
        await page.goto(`./#/${route}`);
        await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
        await expectNoViolations(page);
      });
    }
  });
}
