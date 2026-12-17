import { expect, test } from '@playwright/test';

test('phone navigation exposes every stage and fits its research and benchmark controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Workflow navigation' });
  const stages = page.getByRole('navigation', { name: 'Workflow stages' });
  for (const path of ['/research', '/lab', '/agent-training', '/visual-task-factory', '/world']) {
    await menu.click();
    await stages.locator(`a[href="${path}"]`).click();
    await expect(page).toHaveURL(path);
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('h1')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (path === '/research' || path === '/lab') {
      const tabs = page.locator('main > nav');
      await expect(tabs.getByRole('button')).toHaveCount(6);
      await expect.poll(() => tabs.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
    }
  }
  await expect(page.locator('.canvas-panel canvas[data-rendered]')).toBeVisible({ timeout: 45000 });
});
