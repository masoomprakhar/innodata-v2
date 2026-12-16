import { createInterface } from 'node:readline';
import { chromium } from 'playwright';

const origin = process.env.TERRAFORGE_CAPTURE_ORIGIN ?? 'http://127.0.0.1:3000';
const channel = process.env.TERRAFORGE_BROWSER_CHANNEL;
const args = process.env.TERRAFORGE_CAPTURE_GPU === '1' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
let browser;
let input;
try {
  browser = await chromium.launch({ channel, args, headless: true });
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const response = await page.goto(`${origin}/capture`, { timeout: 35_000 });
  if (!response?.ok()) throw new Error(`Capture page returned HTTP ${response?.status() ?? 'unknown'}`);
  await page.waitForFunction(() => typeof window.terraforgeCapture === 'function', null, { timeout: 35_000 });
  input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  if (process.env.TERRAFORGE_RENDER_HANDSHAKE === '1') process.stdout.write(`${JSON.stringify({ ready: true })}\n`);
  for await (const line of input) {
    try {
      const request = JSON.parse(line);
      const frame = await page.evaluate((data) => window.terraforgeCapture(data), request);
      if (errors.length) throw new Error(errors.join('\n'));
      process.stdout.write(`${JSON.stringify({ frame })}\n`);
    } catch (error) {
      process.stdout.write(`${JSON.stringify({ error: error.message })}\n`);
      break;
    }
  }
} catch (error) {
  process.stdout.write(`${JSON.stringify({ error: error.message })}\n`);
} finally {
  await browser?.close();
  input?.close();
}
