import { expect, test } from '@playwright/test';

test('Research Lab runs a bounded cooperative simulation and displays observed results', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (entry) => { if (entry.type() === 'error') errors.push(entry.text()); });
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Workflow stages' }).getByRole('link', { name: /Research Lab/ }).click();
  await expect(page.getByRole('heading', { name: 'Research Lab', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Multi-agent', exact: true }).click();
  await page.getByLabel('Action budget').fill('8');
  await page.getByLabel('Drones').fill('2');
  await page.getByLabel('Shared cell messages').fill('5');
  await page.getByLabel('Drop one drone halfway through').check();
  await page.getByRole('button', { name: 'Run experiment' }).click();
  await expect(page.getByRole('status')).toContainText('completed', { timeout: 85_000 });
  await expect(page.getByText('dropped', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /observed cells/ })).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/research-lab.png', fullPage: true });
  expect(errors).toEqual([]);
});
