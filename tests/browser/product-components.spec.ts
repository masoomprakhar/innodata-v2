import { expect, test } from '@playwright/test';

test('arena settings enforce controller limits and reflect an available vision provider', async ({ page }) => {
  await page.route('**/api/research/providers', (route) => route.fulfill({ json: {
    checkpoint: true,
    learning: true,
    providers: {
      heuristic: { label: 'RGB heuristic', available: true, external: false },
      openai: { label: 'OpenAI', available: false, external: true },
      gemini: { label: 'Gemini', available: true, external: true },
    },
  } }));
  await page.goto('/lab');
  const run = page.getByRole('button', { name: 'Run benchmark' });
  const prompted = page.getByRole('checkbox', { name: 'Prompted VLM' });
  await expect(run).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Fixed sweep' }).uncheck();
  await expect(run).toBeDisabled();
  await prompted.check();
  await expect(page.getByRole('combobox', { name: 'Vision provider' })).toHaveValue('gemini');
  await expect(run).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Send simulated frames to provider' }).check();
  await expect(run).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Frontier' }).check();
  await page.getByRole('checkbox', { name: 'Fixed sweep' }).check();
  await expect(page.getByRole('checkbox', { name: 'VLA-lite' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: /Human recording/ })).toBeDisabled();
  await expect(page.getByRole('spinbutton', { name: 'Action budget' })).toHaveAttribute('max', '24');
  await prompted.uncheck();
  await expect(page.getByRole('checkbox', { name: 'VLA-lite' })).toBeEnabled();
  await expect(page.getByRole('spinbutton', { name: 'Action budget' })).toHaveAttribute('max', '64');
  await expect(page.getByRole('combobox', { name: 'Vision provider' })).toHaveCount(0);
});

test('guided demo captures the seeded flood live and opens a generated question', async ({ page }) => {
  await page.goto('/lab?panel=demo');
  await page.getByRole('button', { name: 'Generate live capture' }).click();
  const next = page.getByRole('button', { name: 'Continue demo' });
  const error = page.getByRole('main').getByRole('alert');
  await expect(page.getByText(/verified questions$/).or(error)).toBeVisible({ timeout: 90_000 });
  await expect(error).toHaveCount(0);
  await expect(next).toBeEnabled({ timeout: 90_000 });
  await expect(page.getByText(/Live simulated flooded area/)).toBeVisible();
  await expect(page.getByRole('img', { name: /Dataset frame at/ })).toHaveCount(2);
  await next.click();
  await expect(page.getByLabel('Your answer')).toBeEditable();
  await expect(page.getByRole('img', { name: 'Question frame 1' })).toBeVisible();
});
