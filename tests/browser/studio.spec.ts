import { expect, test } from '@playwright/test';

test('World Studio controls, comparison, presets, playback and scenario persistence', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`);
  });
  await page.goto('/');
  await expect(page.getByRole('img', { name: /flooded riverside village/ })).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/workflow.png', fullPage: true });
  await page.getByRole('link', { name: 'Open World Studio' }).click();
  await expect(page.getByRole('heading', { name: 'Riverside Indian Village' })).toBeVisible();
  await expect(page.locator('.canvas-panel canvas[data-rendered]')).toBeVisible();
  await expect(page.getByText('Live connection')).toBeVisible();
  await expect(page.getByTestId('flooded-land')).toHaveText(/%/);
  await page.screenshot({ path: 'docs/screenshots/world-studio.png', fullPage: true });

  const initial = await page.getByTestId('flooded-land').innerText();
  await page.getByRole('slider', { name: 'Water level' }).focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('flooded-land')).not.toHaveText(initial);
  await expect(page.locator('.viewport-readout strong')).toHaveText('12.0 m');
  const selection = page.getByRole('combobox', { name: 'Inspect building' });
  await selection.selectOption({ index: 1 });
  await expect(page.getByText('Flood status', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Satellite' }).click();
  await expect(page.getByRole('button', { name: 'Satellite' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Before and after' }).click();
  await expect(page.locator('.canvas-panel canvas[data-rendered]')).toHaveCount(2);
  await expect(page.getByText('Before · 0.0 m')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/flood-comparison.png', fullPage: true });
  await page.getByRole('button', { name: 'Before and after' }).click();
  await page.getByRole('button', { name: 'Drone' }).click();
  await expect(page.getByRole('button', { name: 'Drone' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Orbit' }).click();

  await page.getByRole('button', { name: 'Step simulation' }).click();
  await expect(page.getByTestId('elapsed')).toHaveText('00:00:01');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByTestId('elapsed')).not.toHaveText('00:00:01');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  await page.getByRole('button', { name: 'Save scenario', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Scenario name').fill('Playwright flood exercise');
  await dialog.getByRole('button', { name: 'Save scenario' }).click();
  await expect(dialog).not.toBeVisible();

  const preset = page.getByLabel('Environment preset');
  await preset.selectOption('urban');
  await expect(page.getByRole('heading', { name: 'Dense Urban Settlement' })).toBeVisible({ timeout: 45_000 });
  await preset.selectOption('floodplain');
  await expect(page.getByRole('heading', { name: 'Agricultural Floodplain' })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Open saved scenarios' }).click();
  await expect(dialog.getByText('Playwright flood exercise')).toBeVisible();
  await dialog.getByRole('button', { name: 'Load', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Riverside Indian Village' })).toBeVisible();
  await expect(page.locator('.viewport-readout strong')).toHaveText('12.0 m');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('terraforge-village-240517.json');
  await page.getByRole('button', { name: 'Reset simulation' }).click();
  await expect(page.getByTestId('elapsed')).toHaveText('00:00:00');
  await expect(page.getByTestId('flooded-land')).toHaveText(initial);
  expect(errors).toEqual([]);
});
