import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const root = fileURLToPath(new URL('../../web/', import.meta.url));
const origin = process.env.DEMO_ORIGIN || 'http://127.0.0.1:4173';
const screenshots = process.env.SCREENSHOT_DIR || path.join(process.env.RUNNER_TEMP || '/tmp', 'argondash-e2e');
const server = spawn('python3', ['-m', 'http.server', '4173', '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' });
let browser;

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(origin);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Local web server did not start');
}

async function guestText(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('#luci');
    return frame?.contentDocument?.body?.innerText || '';
  });
}

try {
  await mkdir(screenshots, { recursive: true });
  await waitForServer();
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  for (const release of ['23.05', '24.10', '25.12']) {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    try {
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await page.locator('#release').selectOption(release);
      await page.locator('#language').selectOption('ru');
      await page.locator('#start').click();
      await page.waitForFunction(
        () => /LuCI отвечает/.test(document.querySelector('#guest-state')?.textContent || ''),
        null,
        { timeout: 600_000 }
      );
      const title = await page.locator('#guest-title').textContent();
      assert.equal(title, `OpenWrt ${release}`, `Wrong running guest for ${release}`);

      await page.waitForFunction(() => {
        const frame = document.querySelector('#luci');
        return frame && !frame.hidden && frame.contentDocument?.body?.innerText?.trim().length > 20;
      }, null, { timeout: 60_000 });
      const russian = await guestText(page);
      assert.match(russian, /пароль|имя пользователя|вход|авторизац/i, `LuCI did not render Russian text for ${release}`);

      await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => /LuCI is responding/.test(document.querySelector('#guest-state')?.textContent || ''), null, { timeout: 60_000 });
      await page.waitForFunction(() => /password|username|authorization|required/i.test(document.querySelector('#luci')?.contentDocument?.body?.innerText || ''), null, { timeout: 60_000 });
      const english = await guestText(page);
      assert.notEqual(english, russian, `LuCI text did not change after switching to English for ${release}`);
      console.log(`${release}: LuCI booted and Russian/English login text switched successfully.`);
    } catch (error) {
      try { await page.screenshot({ path: path.join(screenshots, `openwrt-${release}.png`), fullPage: true }); } catch {}
      const terminal = await page.locator('#terminal').innerText().catch(() => '');
      throw new Error(`OpenWrt ${release} browser smoke test failed: ${error.message}\nQEMU terminal text:\n${terminal.slice(-8000)}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
