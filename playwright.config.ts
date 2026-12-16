import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser', workers: 1, timeout: 180_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:3000', viewport: { width: 1440, height: 900 },
    channel: process.env.TERRAFORGE_BROWSER_CHANNEL,
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
  },
  webServer: [
    { command: 'uv run --no-sync uvicorn apps.api.main:app --host 127.0.0.1 --port 8000', url: 'http://127.0.0.1:8000/api/health',
      env: { TERRAFORGE_DATABASE_URL: 'sqlite://', TERRAFORGE_DATASETS_DIR: `.cache/playwright-datasets-${process.pid}`,
        TERRAFORGE_AGENTS_DIR: `.cache/playwright-agents-${process.pid}` }, timeout: 60_000 },
    { command: 'npm run start', url: 'http://127.0.0.1:3000', timeout: 60_000 },
  ],
});
