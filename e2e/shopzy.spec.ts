import { test, expect, type Page } from '@playwright/test';

async function login(page: Page, role: string, navigate = true) {
  if (navigate) await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email or phone number').fill(`${role}@browser.test`);
  await page.getByLabel('Password', { exact: true }).fill('Browser@Test123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(role === 'owner' ? /\/owner$/ : role === 'super_admin' ? /\/admin$/ : /\/account$/);
}

test('owner lists and confirms a price, admin verifies, customer compares and reports a discrepancy', async ({ browser }) => {
  test.setTimeout(120_000);
  const ownerContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5180' });
  const adminContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5180' });
  const customerContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5180' });
  const owner = await ownerContext.newPage();
  const admin = await adminContext.newPage();
  const customer = await customerContext.newPage();
  try {
    await login(owner, 'owner');
    await owner.getByRole('tab', { name: 'Edit listing & prices' }).click();
    await owner.getByRole('button', { name: 'Add item', exact: true }).click();
    await owner.getByLabel('Compare as').selectOption('aashirvaad-atta-5kg');
    await owner.getByLabel('Price (₹)', { exact: true }).fill('280');
    await owner.getByRole('button', { name: 'Save price list', exact: true }).click();
    await expect(owner.getByText(/Price list saved/).first()).toBeVisible();
    await owner.getByRole('button', { name: 'Confirm all saved prices' }).click();
    await expect(owner.getByText('All saved prices confirmed.')).toBeVisible();

    await customer.goto('/compare?item=atta&catalog=aashirvaad-atta-5kg');
    await expect(customer.getByRole('link', { name: /^Browser Grocery/ })).toHaveCount(0);
    await expect(customer.getByText(/No shop nearby lists/)).toBeVisible();

    await login(admin, 'super_admin');
    await admin.getByRole('tab', { name: /Shops & verification/ }).click();
    await admin.getByRole('row').filter({ hasText: 'Browser Grocery' }).getByRole('button', { name: 'Review', exact: true }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Verify', exact: true }).click();
    await expect(admin.getByText('Browser Grocery verified', { exact: true })).toBeVisible();
    await admin.getByRole('link', { name: 'Shopzy home', exact: true }).first().click();
    await expect(admin.getByRole('link', { name: /Grocery & Kirana/ }).first()).toContainText('2 shops');

    await login(customer, 'customer');
    await customer.goto('/search?q=Browser%20Grocery');
    await expect(customer.getByRole('link', { name: /Browser Grocery/ }).first()).toBeVisible();
    await customer.goto('/compare?item=atta');
    await expect(customer.getByText('Choose an exact item above')).toBeVisible();
    await customer.getByLabel('Choose the exact item or service').selectOption('aashirvaad-atta-5kg');
    await expect(customer.getByRole('link', { name: /^Browser Grocery/ })).toBeVisible();
    await expect(customer.getByText('₹280', { exact: true })).toBeVisible();
    await expect(customer.getByText('Price confirmed today', { exact: true })).toBeVisible();
    await expect(customer.getByText(/Showing 1 of 1 matching shop/)).toBeVisible();
    await customer.getByRole('button', { name: 'Report incorrect price' }).click();
    await customer.getByLabel('Price you observed').fill('300');
    await customer.getByLabel('What was incorrect?').fill('The shop charged 300 for this exact 5 kg pack.');
    await customer.getByRole('button', { name: 'Send report', exact: true }).click();
    await expect(customer.getByText('Price report sent to the shop owner.')).toBeVisible();

    await owner.reload();
    await expect(owner.getByRole('heading', { name: 'Owner dashboard' })).toBeVisible();
    await owner.getByRole('tab', { name: 'Edit listing & prices' }).click();
    await expect(owner.getByText('The shop charged 300 for this exact 5 kg pack.')).toBeVisible();
    await owner.getByRole('button', { name: 'Mark resolved' }).click();
    await expect(owner.getByText('Customer price reports (0)')).toBeVisible();
  } finally {
    await Promise.all([ownerContext.close(), adminContext.close(), customerContext.close()]);
  }
});

test('signing out and switching accounts clears private cached lists without a page reload', async ({ page }) => {
  await login(page, 'customer');
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Saved shops' }).click();
  await expect(page.getByRole('link', { name: 'Browser Bookmarks', exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.getByRole('link', { name: 'Sign In', exact: true }).click();
  await login(page, 'owner', false);
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Saved shops' }).click();
  await expect(page.getByText('Nothing saved yet', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browser Bookmarks', exact: true })).toHaveCount(0);
});

test('account deletion requires a password and displays an incorrect-password error', async ({ page }) => {
  await login(page, 'disposable');
  await page.getByRole('button', { name: /Delete my account/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete SHOPZY Account?' });
  const submit = dialog.getByRole('button', { name: 'Yes, Delete My Account' });
  await expect(submit).toBeDisabled();
  await dialog.getByLabel('Current password to delete account').fill('WrongPassword');
  await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText('Incorrect password');
  await dialog.getByLabel('Current password to delete account').fill('Browser@Test123');
  await submit.click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('link', { name: 'Sign In', exact: true })).toBeVisible();
});

test('a failed logout shows an error and keeps the session visible for retry', async ({ page }) => {
  await login(page, 'customer');
  await page.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'Temporary outage' } }) }));
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByText('Could not sign out. Please try again.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Account menu', exact: true })).toBeVisible();
  await page.unroute('**/api/v1/auth/logout');
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign In', exact: true })).toBeVisible();
});

test('failed comparison requests show a retry state, not an empty result', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/shops/compare?**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'Temporary outage' } }) }));
  await page.goto('/compare?item=atta&catalog=aashirvaad-atta-5kg');
  await expect(page.getByText('Could not load price comparisons. Please try again.')).toBeVisible();
  await expect(page.getByText(/No shop nearby lists/)).toHaveCount(0);
  await page.unroute('**/api/v1/shops/compare?**');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByText('Could not load price comparisons. Please try again.')).toHaveCount(0);
  await expect(page.getByText(/Comparing:/)).toBeVisible();
});

test('denied location permission uses and labels the Bhopal fallback on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (_success: unknown, failure: (error: { code: number }) => void) => failure({ code: 1 }) } });
  });
  await page.goto('/compare?item=atta');
  await page.getByRole('button', { name: 'Use my location', exact: true }).click();
  await expect(page.getByText(/Within 5 km of Bhopal city centre \(location unavailable\)/)).toBeVisible();
  await page.getByLabel('Choose the exact item or service').selectOption('aashirvaad-atta-5kg');
  await expect(page.getByText(/Comparing:/)).toBeVisible();
});

test('home page category counts match published listings', async ({ page, request }) => {
  const response = await request.get('http://127.0.0.1:4100/api/v1/categories');
  const { data } = await response.json();
  await page.goto('/');
  const category = page.getByRole('link', { name: /Grocery & Kirana/ }).first();
  await expect(category).toContainText(`${data[0].shopCount} shop`);
  await expect(page.getByText('10,000+', { exact: true })).toHaveCount(0);
});
