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

async function wasmFunctionNames(indices) {
  const response = await fetch(new URL('/assets/qemu/qemu-system-aarch64.wasm', origin));
  if (!response.ok) throw new Error(`QEMU-Wasm download failed: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let offset = 8;
  const readU32 = end => {
    let value = 0;
    let shift = 0;
    while (offset < end) {
      const byte = bytes[offset++];
      value |= (byte & 0x7f) << shift;
      if (!(byte & 0x80)) return value >>> 0;
      shift += 7;
    }
    throw new Error('Invalid WebAssembly LEB128 value');
  };
  const readString = end => {
    const length = readU32(end);
    const value = new TextDecoder().decode(bytes.subarray(offset, offset + length));
    offset += length;
    return value;
  };
  const names = new Map();
  while (offset < bytes.length) {
    const sectionId = bytes[offset++];
    const sectionSize = readU32(bytes.length);
    const sectionEnd = offset + sectionSize;
    if (sectionId === 0 && readString(sectionEnd) === 'name') {
      while (offset < sectionEnd) {
        const subsectionId = bytes[offset++];
        const subsectionSize = readU32(sectionEnd);
        const subsectionEnd = offset + subsectionSize;
        if (subsectionId === 1) {
          const count = readU32(subsectionEnd);
          for (let i = 0; i < count; i++) {
            const index = readU32(subsectionEnd);
            names.set(index, readString(subsectionEnd));
          }
        }
        offset = subsectionEnd;
      }
    } else {
      offset = sectionEnd;
    }
  }
  return indices.map(index => `${index}=${names.get(index) || '(no name section entry)'}`).join(', ');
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
    const browserLog = [];
    let rejectFatalRuntimeError;
    const fatalRuntimeError = new Promise((_, reject) => { rejectFatalRuntimeError = reject; });
    page.on('console', message => {
      browserLog.push(`[console:${message.type()}] ${message.text()}`);
      if (message.type() === 'error' && /worker sent an error|Cannot convert .* to a BigInt/i.test(message.text())) {
        rejectFatalRuntimeError(new Error(message.text()));
      }
    });
    page.on('pageerror', error => {
      browserLog.push(`[pageerror] ${error.stack || error.message}`);
      if (/Cannot convert .* to a BigInt/i.test(error.message)) rejectFatalRuntimeError(error);
    });
    page.on('requestfailed', request => browserLog.push(`[requestfailed] ${request.url()} ${request.failure()?.errorText || ''}`));
    page.setDefaultTimeout(30_000);
    try {
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await page.locator('#release').selectOption(release);
      await page.locator('#language').selectOption('ru');
      await page.locator('#start').click();
      await Promise.race([
        page.waitForFunction(
          () => {
            const guest = document.querySelector('#guest-state')?.textContent || '';
            return /LuCI отвечает/.test(guest) || /Не удалось запустить/.test(guest);
          },
          null,
          { timeout: 240_000 }
        ),
        fatalRuntimeError
      ]);
      const state = await page.locator('#guest-state').textContent();
      assert.match(state || '', /LuCI отвечает/, `OpenWrt ${release} reported startup failure: ${state}`);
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
      const pageState = await page.locator('#state').innerText().catch(() => '');
      const guestState = await page.locator('#guest-state').innerText().catch(() => '');
      const guestPage = await guestText(page).catch(() => '');
      const runtime = await page.evaluate(() => {
        const frame = document.querySelector('#luci');
        const module = window.argondashModule;
        return JSON.stringify({
          crossOriginIsolated,
          serviceWorkerControlled: Boolean(navigator.serviceWorker?.controller),
          modulePresent: Boolean(module),
          moduleCalledRun: module?.calledRun,
          moduleRuntimeInitialized: module?.runtimeInitialized,
          moduleRunDependencies: module?.runDependencies,
          moduleFilesystemReady: Boolean(module?.FS),
          frameVisible: frame ? !frame.hidden : false,
          frameUrl: frame?.src || '',
          frameReadyState: frame?.contentDocument?.readyState || '',
          frameTextLength: frame?.contentDocument?.body?.innerText?.length || 0
        });
      }).catch(() => 'unavailable');
      const failedFunctionIndex = Number(error.message.match(/\"fn\":(\d+)/)?.[1]);
      const wasmIndices = [3344, 3345, 2795, 4423, ...(Number.isInteger(failedFunctionIndex) ? [failedFunctionIndex] : [])];
      const wasmNames = await wasmFunctionNames(wasmIndices).catch(error => `unavailable: ${error.message}`);
      const tableEntry = Number.isInteger(failedFunctionIndex) ? await page.evaluate(index => {
        const module = window.argondashModule;
        try {
          const fn = module?.getWasmTableEntry?.(index);
          return fn ? JSON.stringify({ name: fn.name, length: fn.length, source: String(fn).slice(0, 500) }) : 'unavailable';
        } catch (error) { return `unavailable: ${error.message}`; }
      }, failedFunctionIndex).catch(error => `unavailable: ${error.message}`) : 'no function index';
      throw new Error(`OpenWrt ${release} browser smoke test failed: ${error.message}\nPage state: ${pageState}\nGuest state: ${guestState}\nLuCI body: ${guestPage.slice(0, 4000)}\nQEMU runtime: ${runtime}\nQEMU terminal text:\n${terminal.slice(-8000)}\nWASM function names: ${wasmNames}\nActual WASM table entry: ${tableEntry}\nBrowser log:\n${browserLog.slice(-100).join('\n')}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
