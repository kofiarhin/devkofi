// @ts-check
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { seedOutreachE2E } = require('./seedOutreachE2E');

const API = process.env.OUTREACH_E2E_API;
const SHOTS = path.join(__dirname, '../../.tmp/e2e-screenshots');
if (API) fs.mkdirSync(SHOTS, { recursive: true });

test.describe.configure({ mode: 'serial' });
// Runs only under playwright.outreach.config.js, which provides the disposable environment.
test.skip(!API, 'Run with: npx playwright test -c playwright.outreach.config.js');

test.beforeAll(async () => {
  await seedOutreachE2E({
    uri: process.env.MONGO_URI,
    adminEmail: process.env.ADMIN_EMAIL,
    adminPassword: process.env.ADMIN_PASSWORD,
  });
});

const shot = (page, testInfo, name) =>
  page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-${name}.png`), fullPage: true });

const login = async (page) => {
  await page.goto('/admin/login');
  await page.getByLabel('Email address').fill(process.env.ADMIN_EMAIL);
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: /sign in|log in|login/i }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
};

const openOutreach = async (page) => {
  await page.getByRole('tab', { name: 'Outreach' }).click();
  await expect(page.getByRole('table')).toBeVisible();
};

const rowFor = (page, name) => page.getByRole('row').filter({ hasText: name });

test('disabled capability hides Outreach and preserves existing admin tabs', async ({ page }) => {
  await page.route('**/api/admin/outreach/status', (route) =>
    route.fulfill({ json: { enabled: false } }));
  const checked = page.waitForResponse('**/api/admin/outreach/status');
  await login(page);
  await checked;
  await expect(page.getByRole('tab', { name: 'Bookings' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Contact Messages' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Newsletter Subscribers' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Outreach' })).toHaveCount(0);
});

test('denied access leaks no outreach data', async ({ page, request }, testInfo) => {
  for (const url of ['/api/admin/outreach/companies', '/api/admin/outreach/companies/northwind.example/conversation', '/api/admin/outreach/export/csv']) {
    const res = await request.get(`${API}${url}`);
    expect(res.status()).toBe(401);
    expect(await res.text()).not.toMatch(/northwind|bluefin|total/i);
  }
  await page.goto('/admin/dashboard');
  await expect(page).toHaveURL(/\/admin\/login/);
  await shot(page, testInfo, '01-denied');
});

test('admin navigates, filters with keyboard and searches', async ({ page }, testInfo) => {
  await login(page);
  await openOutreach(page);
  await expect(rowFor(page, 'Northwind Synthetic Ltd')).toContainText('Contacted · no reply recorded');
  await shot(page, testInfo, '02-active-list');

  const attention = page.getByRole('button', { name: 'Needs attention' });
  await attention.focus();
  await page.keyboard.press('Enter');
  await expect(attention).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('row')).toHaveCount(3); // header + bluefin + cedar
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Reusable contacts' })).toBeFocused();

  await page.getByRole('button', { name: 'All active companies' }).click();
  await page.getByLabel('Search').fill('northwind trading');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByLabel('Search').fill('');
  await page.getByLabel('Status').selectOption('opted_out');
  await expect(rowFor(page, 'Fjord Synthetic')).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(2);
  await shot(page, testInfo, '03-filtered');
});

test('opens exact messages in order with honest missing and error states', async ({ page }, testInfo) => {
  await login(page);
  await openOutreach(page);
  await page.getByRole('button', { name: 'Open Bluefin Synthetic' }).click();
  const dialog = page.getByRole('dialog');
  const messages = dialog.getByRole('list', { name: 'Conversation' }).getByRole('listitem');
  await expect(messages).toHaveCount(2);
  await expect(messages.nth(0)).toContainText('Sent');
  await expect(messages.nth(0)).toContainText('Synthetic: Bluefin');
  await expect(messages.nth(1)).toContainText('Received');
  await expect(messages.nth(1)).toContainText('Thanks, interested!');
  await expect(dialog.locator('script, img, iframe')).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'Open thread in Gmail' })).toHaveAttribute('href', /#all\/thread000blue$/);
  await shot(page, testInfo, '04-messages');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Open Cedar Synthetic' }).click();
  await expect(page.getByRole('dialog')).toContainText('linked Gmail thread could not be found');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: /Open =HYPERLINK/ }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Gmail could not be reached');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Retry' })).toBeVisible();
  await shot(page, testInfo, '05-gmail-error');
});

test('edits notes and upvotes, reading both back', async ({ page }, testInfo) => {
  await login(page);
  await openOutreach(page);
  await page.getByRole('button', { name: 'Open Northwind Synthetic Ltd' }).click();
  await page.getByRole('button', { name: 'Edit details & notes' }).click();
  await page.getByLabel('Internal notes').fill(`Synthetic follow-up note (${testInfo.project.name})`);
  await page.getByRole('button', { name: 'Save company' }).click();
  await expect(page.getByRole('dialog')).toContainText(`Synthetic follow-up note (${testInfo.project.name})`);
  await page.getByRole('button', { name: 'Upvote for a call' }).click();
  await expect(page.getByRole('button', { name: 'Remove from call shortlist' })).toBeVisible();
  await shot(page, testInfo, '06-edited-upvoted');

  await page.reload();
  await openOutreach(page);
  await page.getByRole('button', { name: 'Call shortlist' }).click();
  await expect(rowFor(page, 'Northwind Synthetic Ltd')).toContainText('Upvoted');
  await page.getByRole('button', { name: 'Open Northwind Synthetic Ltd' }).click();
  await expect(page.getByRole('dialog')).toContainText(`Synthetic follow-up note (${testInfo.project.name})`);
  await expect(page.getByRole('dialog')).toContainText('call upvote');
});

const download = async (page, label) => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label }).click()]);
  return fs.readFileSync(await file.path(), 'utf8');
};

test('downloads minimal reusable exports', async ({ page }, testInfo) => {
  await login(page);
  await openOutreach(page);
  await page.getByRole('button', { name: 'Reusable contacts' }).click();
  const csv = await download(page, 'Export CSV');
  expect(csv.split('\n')[0]).toBe('company,mailbox,lastContactAt,replyStatus,callPriority');
  expect(csv).toContain('hello@northwind.example');
  expect(csv).toContain(`"'=HYPERLINK`);
  expect(csv).not.toMatch(/note|cedar|fjord|ember/i);
  const json = JSON.parse(await download(page, 'Export JSON'));
  expect(json.map((row) => Object.keys(row).sort().join())).toEqual(
    json.map(() => 'callPriority,company,lastContactAt,mailbox,replyStatus')
  );
  await shot(page, testInfo, '07-exports');
});

test('cancel then confirm remove & block hides the company everywhere', async ({ page }, testInfo) => {
  await login(page);
  await openOutreach(page);
  await page.getByRole('button', { name: 'Open Northwind Synthetic Ltd' }).click();
  await page.getByRole('button', { name: 'Remove & block' }).click();
  await expect(page.getByRole('dialog')).toContainText('Domains: northwind.example');
  await shot(page, testInfo, '08-block-confirm');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Edit details & notes' })).toBeVisible();

  await page.getByRole('button', { name: 'Remove & block' }).click();
  await page.getByRole('button', { name: 'Confirm remove & block' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Company removed and outreach blocked.' })).toBeVisible();
  await expect(rowFor(page, 'Northwind Synthetic Ltd')).toHaveCount(0);
  await page.getByRole('button', { name: 'Call shortlist' }).click();
  await expect(page.getByText('No companies are on the call shortlist.')).toBeVisible();
  await page.getByRole('button', { name: 'Reusable contacts' }).click();
  const csv = await download(page, 'Export CSV');
  expect(csv).not.toContain('northwind');
  await shot(page, testInfo, '09-after-block');

  // Re-adding under a known alias stays blocked.
  await page.getByRole('button', { name: 'Add company' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Company name').fill('Northwind Trading');
  await dialog.getByLabel('Domains (comma separated)').fill('northwind-new.example');
  await dialog.getByRole('button', { name: 'Add company' }).click();
  await expect(dialog.getByRole('alert')).toContainText('matches a removed company');
  await shot(page, testInfo, '10-readd-blocked');
});

test('other admin tabs still work', async ({ page }) => {
  await login(page);
  await page.getByRole('tab', { name: 'Contact Messages' }).click();
  await expect(page.getByText(/No messages found|Messages could not be loaded/)).toBeVisible();
  await page.getByRole('tab', { name: 'Newsletter Subscribers' }).click();
  await expect(page.getByRole('button', { name: 'Export' })).toBeVisible();
});
