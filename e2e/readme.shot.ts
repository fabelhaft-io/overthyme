import { expect, test, type Page } from '@playwright/test';

/** The README screenshots (`npm run screenshots`), from the synthetic example ("Try an example"). */

const OUT = 'docs/screenshots';

async function example(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page
    .getByTestId('scan-progress')
    .getByText(/^Searched/)
    .waitFor();
  await expect(page.getByTestId('history-summary')).toContainText('6 versions');
}

/** The history from its title to the end of the current view. */
async function shoot(page: Page, name: string) {
  const history = page.getByTestId('history');
  await history.evaluate((element) => element.scrollIntoView());
  await history.screenshot({ path: `${OUT}/${name}.png` });
}

test('timeline', async ({ page }) => {
  await example(page);
  await shoot(page, 'timeline');
});

test('table', async ({ page }) => {
  await example(page);
  await page.getByRole('tab', { name: 'Table' }).click();
  await shoot(page, 'table');
});

test('field history', async ({ page }) => {
  await example(page);
  await page.getByRole('tab', { name: 'Field history' }).click();
  await page.getByRole('combobox', { name: 'Field' }).selectOption('price');
  await shoot(page, 'field');
});
