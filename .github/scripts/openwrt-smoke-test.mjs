import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const root = fileURLToPath(new URL('../../web/', import.meta.url));
const origin = process.env.DEMO_ORIGIN || 'http://127.0.0.1:4173/luci-theme-argondash/';
const screenshots = process.env.SCREENSHOT_DIR || path.join(process.env.RUNNER_TEMP || '/tmp', 'argondash-e2e');
const server = spawn('python3', [fileURLToPath(new URL('./serve-demo.py', import.meta.url))], { stdio: 'ignore' });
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

async function wasmTableTargets(indices) {
  const response = await fetch(new URL('assets/qemu/qemu-system-aarch64.wasm', origin));
  if (!response.ok) throw new Error(`QEMU-Wasm download failed: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const readLeb = state => {
    let value = 0;
    let shift = 0;
    while (state.offset < state.end) {
      const byte = bytes[state.offset++];
      value |= (byte & 0x7f) << shift;
      if (!(byte & 0x80)) return value >>> 0;
      shift += 7;
      if (shift > 35) throw new Error('Invalid WebAssembly LEB128 value');
    }
    throw new Error('Unexpected end of WebAssembly LEB128 value');
  };
  const readString = state => {
    const length = readLeb(state);
    const value = new TextDecoder().decode(bytes.subarray(state.offset, state.offset + length));
    state.offset += length;
    return value;
  };
  const skipLimits = state => {
    const flags = readLeb(state);
    readLeb(state);
    if (flags & 1) readLeb(state);
  };
  const skipExpr = state => {
    let depth = 1;
    let constant = null;
    while (state.offset < state.end && depth) {
      const opcode = bytes[state.offset++];
      if (opcode === 0x0b) { depth--; continue; }
      if (opcode === 0x02 || opcode === 0x03 || opcode === 0x04) {
        depth++;
        state.offset++;
        continue;
      }
      if (opcode === 0x41) {
        let value = 0, shift = 0, byte;
        do {
          byte = bytes[state.offset++];
          value |= (byte & 0x7f) << shift;
          shift += 7;
        } while (byte & 0x80);
        if (constant === null) constant = value >>> 0;
      } else if (opcode === 0x23 || opcode === 0xd2 || opcode === 0xd0) {
        readLeb(state);
      } else if (opcode === 0x42) {
        while (bytes[state.offset++] & 0x80) {}
      } else if (opcode === 0x43) state.offset += 4;
      else if (opcode === 0x44) state.offset += 8;
      else if (opcode === 0x20 || opcode === 0x21 || opcode === 0x22 || opcode === 0x0c || opcode === 0x0d) readLeb(state);
      else if (opcode === 0xfc) {
        const sub = readLeb(state);
        if (sub === 8) { readLeb(state); readLeb(state); }
        else if (sub === 9 || sub === 13 || sub === 15 || sub === 16 || sub === 17) readLeb(state);
        else if (sub === 10) { readLeb(state); readLeb(state); }
        else if (sub === 12 || sub === 14) { readLeb(state); readLeb(state); }
      }
    }
    return constant;
  };
  const names = new Map();
  const table = new Map();
  const types = [];
  const functions = [];
  let importedFunctions = 0;
  let offset = 8;
  while (offset < bytes.length) {
    const sectionId = bytes[offset++];
    const state = { offset, end: bytes.length };
    const sectionSize = readLeb(state);
    state.end = state.offset + sectionSize;
    if (sectionId === 0) {
      const customName = readString(state);
      if (customName === 'name') {
        while (state.offset < state.end) {
          const subsectionId = bytes[state.offset++];
          const sub = { offset: state.offset, end: state.end };
          const size = readLeb(sub);
          sub.end = sub.offset + size;
          if (subsectionId === 1) {
            const count = readLeb(sub);
            for (let i = 0; i < count; i++) names.set(readLeb(sub), readString(sub));
          }
          state.offset = sub.end;
        }
      }
    } else if (sectionId === 1) {
      const count = readLeb(state);
      for (let i = 0; i < count; i++) {
        if (bytes[state.offset++] !== 0x60) throw new Error('Unsupported WebAssembly type entry');
        const params = [];
        for (let n = readLeb(state); n > 0; n--) params.push(bytes[state.offset++]);
        const results = [];
        for (let n = readLeb(state); n > 0; n--) results.push(bytes[state.offset++]);
        const namesByCode = {127:'i32',126:'i64',125:'f32',124:'f64',112:'funcref',111:'externref'};
        types.push(`(${params.map(code => namesByCode[code] || 'type' + code).join(',')})->(${results.map(code => namesByCode[code] || 'type' + code).join(',')})`);
      }
    } else if (sectionId === 2) {
      for (let n = readLeb(state); n > 0; n--) {
        readString(state); readString(state);
        const kind = bytes[state.offset++];
        if (kind === 0) { readLeb(state); importedFunctions++; }
        else if (kind === 1) { state.offset++; skipLimits(state); }
        else if (kind === 2) skipLimits(state);
        else if (kind === 3) { state.offset += 2; }
        else if (kind === 4) { state.offset++; readLeb(state); }
        else throw new Error('Unknown WebAssembly import kind');
      }
    } else if (sectionId === 3) {
      for (let n = readLeb(state); n > 0; n--) functions.push(readLeb(state));
    } else if (sectionId === 9) {
      for (let n = readLeb(state); n > 0; n--) {
        const flags = readLeb(state);
        const active = flags === 0 || flags === 2 || flags === 4 || flags === 6;
        const expressions = flags >= 4;
        let tableIndex = 0, tableOffset = null;
        if (flags === 2 || flags === 6) tableIndex = readLeb(state);
        if (active) tableOffset = skipExpr(state);
        if (!expressions && flags !== 0) state.offset++;
        if (expressions && flags !== 4) state.offset++;
        const entries = [];
        for (let count = readLeb(state); count > 0; count--) {
          if (expressions) {
            const opcode = bytes[state.offset++];
            entries.push(opcode === 0xd2 ? readLeb(state) : null);
            while (bytes[state.offset++] !== 0x0b) {}
          } else entries.push(readLeb(state));
        }
        if (active && tableOffset !== null) {
          for (let i = 0; i < entries.length; i++) table.set(`${tableIndex}:${tableOffset + i}`, entries[i]);
        }
      }
    }
    offset = state.end;
  }
  return indices.map(index => {
    const functionIndex = table.get(`0:${index}`);
    const typeIndex = Number.isInteger(functionIndex)
      ? functionIndex < importedFunctions ? null : functions[functionIndex - importedFunctions]
      : null;
    return `table[0:${index}]=${functionIndex ?? 'unmapped'} ${Number.isInteger(functionIndex) ? names.get(functionIndex) || '(unnamed)' : ''} ${Number.isInteger(typeIndex) ? types[typeIndex] || '(unknown type)' : ''}`.trim();
  }).join(', ');
}

async function guestText(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('#runtime')?.contentDocument?.querySelector('#luci');
    return frame?.contentDocument?.body?.innerText || '';
  });
}

try {
  await mkdir(screenshots, { recursive: true });
  await waitForServer();
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  for (const release of ['24.10', '23.05', '25.12']) {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await context.newPage();
    const browserLog = [];
    let rejectFatalRuntimeError;
    const fatalRuntimeError = new Promise((_, reject) => { rejectFatalRuntimeError = reject; });
    page.on('console', message => {
      browserLog.push(`[console:${message.type()}] ${message.text()}`);
      if (message.type() === 'error' && /worker sent an error|Cannot convert .* to a BigInt|function signature mismatch|wasmTable is not defined/i.test(message.text())) {
        rejectFatalRuntimeError(new Error(message.text()));
      }
    });
    page.on('pageerror', error => {
      browserLog.push(`[pageerror] ${error.stack || error.message}`);
      if (/Cannot convert .* to a BigInt/i.test(error.message)) rejectFatalRuntimeError(error);
    });
    page.on('response', response => {
      if (response.url().includes('/__luci__/') && response.status() >= 500) {
        rejectFatalRuntimeError(new Error(`LuCI bridge returned ${response.status()} for ${response.url()}`));
      }
    });
    page.on('requestfailed', request => browserLog.push(`[requestfailed] ${request.url()} ${request.failure()?.errorText || ''}`));
    page.setDefaultTimeout(30_000);
    try {
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      assert.equal(await page.locator('#release').inputValue(), '24.10');
      assert.equal(await page.locator('#language').inputValue(), 'en');
      await page.locator('#start').click();
      await page.locator('#runtime').waitFor({ state: 'attached', timeout: 90_000 });
      await page.locator('#stop').click();
      assert.equal(await page.locator('#runtime').count(), 0, 'Stop must remove the runtime');
      assert.equal(await page.locator('#release').isEnabled(), true);
      await page.locator('#release').selectOption(release);
      await page.locator('#language').selectOption('ru');
      const bootStarted = Date.now();
      await page.locator('#start').click();
      await Promise.race([
        page.waitForFunction(
          () => {
            const guest = document.querySelector('#guest-state')?.textContent || '';
            return /LuCI отвечает/.test(guest) || /Не удалось запустить/.test(guest);
          },
          null,
          { timeout: 120_000 }
        ),
        fatalRuntimeError
      ]);
      console.log(`OpenWrt ${release}: LuCI ready in ${((Date.now() - bootStarted) / 1000).toFixed(1)}s`);
      const state = await page.locator('#guest-state').textContent();
      assert.match(state || '', /LuCI отвечает/, `OpenWrt ${release} reported startup failure: ${state}`);
      const title = await page.locator('#guest-title').textContent();
      assert.equal(title, `OpenWrt ${release}`, `Wrong running guest for ${release}`);

      const frame = page.frameLocator('#runtime').frameLocator('#luci');
      await frame.locator('input[name="luci_password"]').waitFor({ state: 'visible', timeout: 180_000 });
      const submit = frame.locator('input[type="submit"], button[type="submit"]').first();
      await submit.waitFor({ state: 'visible', timeout: 180_000 });
      const label = element => element.value || element.textContent || '';
      const staticCheck = await page.locator('#runtime').evaluate(async element => {
        const win = element.contentWindow;
        const response = await win.fetch(new URL('__luci__/'+new URL(win.location.href).searchParams.get('instance')+'/luci-static/argondash/css/cascade.css', win.location.href));
        return { status: response.status, source: response.headers.get('X-ArgonDash-Static'), length: (await response.text()).length };
      });
      assert.equal(staticCheck.status, 200, 'ArgonDash stylesheet must load');
      assert.equal(staticCheck.source, '1', 'ArgonDash stylesheet must bypass the guest bridge');
      assert.ok(staticCheck.length > 1000, 'ArgonDash stylesheet must contain its rules');
      const russian = await submit.evaluate(label);
      assert.match(russian, /войти|вход|авторизац/i, `LuCI did not render Russian login for ${release}: ${russian}`);

      await page.locator('#language').selectOption('en');
      await page.waitForFunction(() => /LuCI is responding/.test(document.querySelector('#guest-state')?.textContent || ''), null, { timeout: 180_000 });
      await page.waitForFunction(() => {
        const button = document.querySelector('#runtime')?.contentDocument?.querySelector('#luci')?.contentDocument?.querySelector('input[type="submit"], button[type="submit"]');
        return /log in|login|sign in|authenticate/i.test(button?.value || button?.textContent || '');
      }, null, { timeout: 180_000 });
      const english = await submit.evaluate(label);
      assert.notEqual(english, russian, `LuCI login did not change language for ${release}`);
      const action = await frame.locator('form').first().getAttribute('action');
      assert.ok(action?.startsWith('/luci-theme-argondash/__luci__/'), 'Login action must retain the Pages prefix');
      assert.equal((action.match(/luci-theme-argondash/g) || []).length, 1, 'Login action must not duplicate the Pages prefix');
      await submit.click();
      await frame.locator('.cbi-map, .Dashboard').first().waitFor({state:'visible', timeout:300_000});
      await page.waitForFunction(() => {
        const doc = document.querySelector('#runtime')?.contentDocument?.querySelector('#luci')?.contentDocument;
        return /log out|logout|no password set|go to password configuration|status/i.test(doc?.body?.innerText || '') && !doc?.querySelector('input[name="luci_password"]');
      }, null, { timeout: 180_000 });

      const dashboard = await page.locator('#runtime').evaluate(async element => {
        const win = element.contentWindow;
        const instance = new URL(win.location.href).searchParams.get('instance');
        const response = await win.fetch(new URL('__luci__/'+instance+'/luci-static/resources/view/dashboard/index.js', win.location.href));
        return { status: response.status, source: response.headers.get('X-ArgonDash-Static'), length: (await response.text()).length };
      });
      assert.equal(dashboard.status, 200, 'LuCI dashboard module must be available');
      assert.equal(dashboard.source, '1', 'Dashboard module must be served from the guest archive');
      assert.ok(dashboard.length > 100, 'Dashboard module must contain JavaScript');

      await page.locator('#console-toggle').click();
      await page.waitForFunction(() => document.querySelector('#runtime')?.contentDocument?.querySelector('#console-wrap')?.classList.contains('closed') === false);
      await page.locator('#console-toggle').click();
      await page.locator('#stop').click();
      assert.equal(await page.locator('#runtime').count(), 0);
      console.log(`${release}: LuCI booted and Russian/English login text switched successfully.`);
    } catch (error) {
      try { await page.screenshot({ path: path.join(screenshots, `openwrt-${release}.png`), fullPage: true }); } catch {}
      const terminal = await page.frameLocator('#runtime').locator('#terminal').innerText({timeout:1000}).catch(() => '');
      const pageState = await page.locator('#state').innerText().catch(() => '');
      const guestState = await page.locator('#guest-state').innerText().catch(() => '');
      const guestPage = await guestText(page).catch(() => '');
      const runtime = await page.evaluate(() => {
        const runtime = document.querySelector('#runtime')?.contentWindow;
        const frame = runtime?.document.querySelector('#luci');
        const module = runtime?.argondashModule;
        return JSON.stringify({
          bridgeDiagnostics:runtime?.argondashBridgeDiagnostics, mailboxDebug:runtime?.argondashMailboxDebug, mailboxStage:runtime?.argondashMailboxStage,
          serial:runtime?.argondashSerialLog?.(),
          bridgeFiles: (()=>{try{
            const fs=module.FS,base='/.wasmenv/argondash-bridge';
            return {status:fs.readFile(base+'/status',{encoding:'utf8'}),
              requests:fs.readdir(base+'/requests'),responses:fs.readdir(base+'/responses')};
          }catch(error){return String(error)}})(),
          crossOriginIsolated,
          serviceWorkerControlled: Boolean(navigator.serviceWorker?.controller),
          guestBridgeReady: (() => { try { return Boolean(document.querySelector('#guest-state')?.textContent?.match(/LuCI отвечает|LuCI is responding/)); } catch { return false; } })(),
          guestBridgeStatus: (() => { try { return module?.FS?.readFile('/tmp/guest-serial.log', { encoding: 'utf8' }).includes('__ARGON_BRIDGE_READY__') ? 'ready' : ''; } catch { return ''; } })(),
          modulePresent: Boolean(module),
          moduleCalledRun: module?.calledRun,
          moduleRuntimeInitialized: module?.runtimeInitialized,
          moduleRunDependencies: module?.runDependencies,
          moduleFilesystemReady: Boolean(module?.FS),
          qemuLog: (() => { try { return module.FS.readFile('/tmp/qemu.log', { encoding: 'utf8' }).slice(-8000); } catch { return ''; } })(),
          guestSerial: (() => { try { return module.FS.readFile('/tmp/guest-serial.log', { encoding: 'utf8' }).slice(-12000); } catch { return ''; } })(),
          frameVisible: frame ? !frame.hidden : false,
          frameUrl: frame?.src || '',
          frameReadyState: frame?.contentDocument?.readyState || '',
          frameTextLength: frame?.contentDocument?.body?.innerText?.length || 0
        });
      }).catch(() => 'unavailable');
      const failedFunctionIndex = Number(error.message.match(/\"fn\":(\d+)/)?.[1]);
      const wasmIndices = [3344, 3345, 2795, 4423, ...(Number.isInteger(failedFunctionIndex) ? [failedFunctionIndex] : [])];
      const wasmNames = await wasmTableTargets(wasmIndices).catch(error => `unavailable: ${error.message}`);
      throw new Error(`OpenWrt ${release} browser smoke test failed: ${error.message}\nPage state: ${pageState}\nGuest state: ${guestState}\nLuCI body: ${guestPage.slice(0, 4000)}\nQEMU runtime: ${runtime}\nQEMU terminal text:\n${terminal.slice(-8000)}\nWASM table mappings and function signatures: ${wasmNames}\nBrowser log:\nInitial browser log:\n${browserLog.slice(0,40).join('\n')}\nRecent browser log:\n${browserLog.slice(-20).join('\n')}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
