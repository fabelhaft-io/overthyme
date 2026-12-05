import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { OFFICIAL } from './helpers.ts';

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

    test('the start page on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 740 });
      await page.goto('./');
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
