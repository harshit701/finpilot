import { expect, test, type Page } from '@playwright/test';

/**
 * The after-deploy smoke test from docs/release-checklist.md, run in a real
 * browser at desktop and phone width: register, log in, add an entry, see it
 * on Home and in History, log out, and check the old session cannot load Home.
 *
 * Every run registers a fresh throwaway account on the CI database. It never
 * runs against the live site.
 */

// Throwaway, used only against the CI database. Meets the register rules:
// 10+ characters, upper and lower case, a digit and a symbol.
const PASSWORD = 'Smoke-test-only-9';

async function passConsentIfAsked(page: Page) {
  const agree = page.getByRole('button', { name: 'I agree' });
  const addEntry = page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Add an entry' });
  await expect(agree.or(addEntry)).toBeVisible();
  if (await agree.isVisible()) await agree.click();
  await expect(addEntry).toBeVisible();
}

test('register, add an entry, see it on Home and in History, log out', async ({ page }, testInfo) => {
  const email = `smoke-${testInfo.project.name}-${Date.now()}@example.test`;

  await test.step('register', async () => {
    await page.goto('/register');
    await page.getByLabel('Your name (optional)').fill('Smoke Test');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  });

  await test.step('log in', async () => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page).toHaveURL(/\/$/);
    await passConsentIfAsked(page);
  });

  await test.step('add a spending entry', async () => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Add an entry' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add an entry' });
    await sheet.getByRole('group', { name: 'Kind of entry' }).getByRole('button', { name: 'Spending' }).click();
    await sheet.getByLabel('Amount').fill('1234.56');
    await sheet.getByLabel('Note (optional)').fill('Smoke test lunch');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('status')).toContainText('Saved ₹1,234.56');
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(sheet).toBeHidden();
  });

  await test.step('Home shows it in Out', async () => {
    // Reload so the figure comes from the server, not from the sheet's state.
    await page.reload();
    await passConsentIfAsked(page);
    await expect(page.getByRole('link', { name: /^Out\s*₹1,234\.56$/ })).toBeVisible();
  });

  await test.step('Out links to the same entry in History', async () => {
    await page.getByRole('link', { name: /^Out\s*₹1,234\.56$/ }).click();
    await expect(page).toHaveURL(/\/history/);
    await expect(page.getByText('Smoke test lunch').first()).toBeVisible();
    await expect(page.locator('.history-summary')).toContainText('Spent ₹1,234.56');
  });

  await test.step('log out, and the old session cannot load Home', async () => {
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });
});
