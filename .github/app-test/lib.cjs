// Shared test helpers for the Terit app tests. A "device" wraps one running copy of the app:
//   windows  - the installed Terit.exe (Electron), driven by Playwright
//   android  - the installed APK in the Android emulator, its WebView driven by Playwright
//   web      - the same web build in Chromium, used as a second device for sync checks
// All copies talk to a local Firebase emulator (project demo-terit), never the live project.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = path.resolve(process.env.TEST_OUT || 'test-out');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Never wait more than ms for a promise (a stuck WebView must not hang the whole run).
const within = (p, ms, fallback) => Promise.race([Promise.resolve(p).catch(() => fallback), sleep(ms).then(() => fallback)]);

function record(persona, device, step, ok, detail = '') {
  const row = { persona, device, step, ok, detail: String(detail).slice(0, 400) };
  results.push(row);
  console.log(`RESULT ${ok ? 'PASS' : 'FAIL'} [${device}] ${persona} :: ${step}${detail ? ' :: ' + row.detail : ''}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
}

/** Wraps one persona run on one device: ctx.step('name', async () => {...}) records pass/fail. */
function makeCtx(persona, device) {
  const ctx = {
    persona,
    device,
    async step(name, fn, { critical = false } = {}) {
      try {
        // A step that hangs (a dialog that never opens, a stuck WebView) fails after 2 minutes.
        let timer;
        const limit = new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('step took over 2 minutes')), 120000)));
        const detail = await Promise.race([fn(), limit]).finally(() => clearTimeout(timer));
        record(persona, device.kind, name, true, typeof detail === 'string' ? detail : '');
        return true;
      } catch (e) {
        record(persona, device.kind, name, false, e && e.message ? e.message.split('\n')[0] : e);
        await within(device.shot(`${persona}-${name}`), 10000);
        const body = (await within(device.page.locator('body').innerText({ timeout: 3000 }), 5000, '')) || '(no answer from the app window)';
        console.log(`SCREEN [${device.kind}] ${persona} :: ${name} :: ${body.replace(/\s+/g, ' ').slice(0, 500)}`);
        if (critical) throw new Error(`critical step failed: ${name}`);
        return false;
      }
    },
    expect(cond, message) {
      if (!cond) throw new Error(message);
    },
    sleep,
  };
  return ctx;
}

// Everything the app logs goes to the job log, so a failed step can be explained.
function watchConsole(page, kind) {
  page.on('console', (m) => {
    if (['error', 'warning', 'log'].includes(m.type())) console.log(`CONSOLE [${kind}] ${m.type()}: ${m.text().replace(/key=[^&"\s]*/gi, 'key=…').slice(0, 300)}`);
  });
  page.on('pageerror', (e) => console.log(`PAGEERROR [${kind}] ${String(e.message).slice(0, 300)}`));
}

function safeName(s) {
  return String(s).replace(/[^a-z0-9_-]+/gi, '_').slice(0, 80);
}

// ---- devices -------------------------------------------------------------------------------

// Chromium: use the Chrome already installed on GitHub's machines (Playwright's own build is not
// offered for every runner image).
const launchChrome = (chromium) => chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' });

async function openWindows(exePath, { offline = false } = {}) {
  const { _electron, chromium } = require('playwright-core');
  const app = await _electron.launch({ executablePath: exePath, timeout: 60000 });
  // Capture what the app would open in the normal browser, so the test can play the browser.
  await app.evaluate(({ shell, session }, startOffline) => {
    global.__opened = [];
    shell.openExternal = async (u) => {
      global.__opened.push(u);
    };
    // "No internet": block only the Firebase emulator, as a lost connection would; the app's own
    // local server keeps working, as it does on a real computer.
    global.__offline = startOffline;
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://127.0.0.1:9099/*', 'http://127.0.0.1:8080/*', 'http://localhost:9099/*', 'http://localhost:8080/*'] }, (d, cb) => cb({ cancel: global.__offline }));
  }, offline);
  let isOffline = offline;
  const page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  watchConsole(page, 'windows');
  let browser = null;
  const device = {
    kind: 'windows',
    page,
    async signIn(user) {
      await app.evaluate(() => {
        global.__opened = [];
      });
      await page.getByRole('button', { name: /Continue with Google/i }).first().click();
      let url = null;
      for (let i = 0; i < 40 && !url; i++) {
        url = await app.evaluate(() => global.__opened.find((u) => u.includes('/native-sign-in.html#n=')) || null);
        if (!url) await sleep(250);
      }
      if (!url) throw new Error('the app did not open the browser sign-in page');
      browser = browser || (await launchChrome(chromium));
      const tab = await browser.newPage();
      watchConsole(tab, 'windows-browser');
      await tab.goto(`${url}&testUser=${encodeURIComponent(user.sub)}`);
      await tab.getByRole('button', { name: /Continue with Google/i }).click();
      await tab.getByText(/Signed in\. You can close this tab/).waitFor({ timeout: 15000 });
      await tab.close();
    },
    async setOffline(off) {
      isOffline = off;
      await app.evaluate((_e, v) => {
        global.__offline = v;
      }, off);
    },
    async reload() {
      await page.reload();
      await page.waitForLoadState('domcontentloaded');
    },
    async restart() {
      // Close and start the app again, like closing the window and opening Terit from the Start menu.
      await device.close();
      const again = await openWindows(exePath, { offline: isOffline });
      Object.assign(device, again, { kind: 'windows' });
      return device;
    },
    async shot(name) {
      await page.screenshot({ path: path.join(OUT, `windows-${safeName(name)}.png`) });
    },
    async close() {
      await app.close().catch(() => {});
      if (browser) await browser.close().catch(() => {});
      browser = null;
    },
    app,
  };
  return device;
}

function adb(cmd) {
  return execSync(`adb ${cmd}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

async function openAndroid(pkg = 'com.terit.app') {
  const { _android } = require('playwright-core');
  const [dev] = await _android.devices();
  dev.setDefaultTimeout(30000);
  adb('reverse tcp:9099 tcp:9099');
  adb('reverse tcp:8080 tcp:8080');
  adb(`shell am start -W -n ${pkg}/.MainActivity`);
  await sleep(4000);
  // A busy test phone can take a while to show the app's WebView; try twice.
  let webview;
  for (let attempt = 1; attempt <= 2 && !webview; attempt++) {
    webview = await dev.webView({ pkg, timeout: 120000 }).catch((e) => {
      console.log(`WEBVIEW attempt ${attempt} failed: ${e.message.split('\n')[0]}`);
      if (attempt === 1) adb(`shell am start -W -n ${pkg}/.MainActivity`);
      return null;
    });
  }
  if (!webview) throw new Error('the app window did not appear on the Android test phone');
  const page = await webview.page();
  page.setDefaultTimeout(20000);
  watchConsole(page, 'android');
  const device = {
    kind: 'android',
    page,
    dev,
    async signIn(user) {
      await page.evaluate((u) => {
        window.__TERIT_TEST_GOOGLE_USER__ = u;
      }, user);
      await page.getByRole('button', { name: /Continue with Google/i }).first().click();
      // Report what the app shows while signing in, to explain a failure.
      for (let i = 0; i < 4; i++) {
        await sleep(4000);
        const txt = await within(page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)), 5000, '(no answer)');
        console.log(`SIGNIN [android] +${(i + 1) * 4}s: ${txt}`);
        if (!/Continue with Google/.test(txt)) break;
      }
    },
    async setOffline(off) {
      // The phone reaches the emulator through adb port forwarding; removing it is "no internet".
      if (off) {
        adb('reverse --remove tcp:8080');
        adb('reverse --remove tcp:9099');
      } else {
        adb('reverse tcp:9099 tcp:9099');
        adb('reverse tcp:8080 tcp:8080');
      }
    },
    async reload() {
      await page.reload();
      await page.waitForLoadState('domcontentloaded');
    },
    async restart() {
      // Swipe the app away and open it again.
      adb(`shell am force-stop ${pkg}`);
      await sleep(1000);
      const again = await openAndroid(pkg);
      Object.assign(device, again, { kind: 'android' });
      return device;
    },
    async shot(name) {
      fs.writeFileSync(path.join(OUT, `android-${safeName(name)}.png`), await dev.screenshot());
    },
    async close() {},
  };
  return device;
}

async function openWeb(baseUrl) {
  const { chromium } = require('playwright-core');
  const browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 412, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  watchConsole(page, 'web');
  await page.goto(baseUrl);
  let offline = false;
  await context.route(/:(9099|8080)\//, (route) => (offline ? route.abort('internetdisconnected') : route.continue()));
  const device = {
    kind: 'web',
    page,
    async signIn(user) {
      // Emulator builds accept a made-up Google account (src/lib/nativeAuth.ts).
      await page.evaluate((u) => {
        window.__TERIT_TEST_GOOGLE_USER__ = u;
      }, user);
      await page.getByRole('button', { name: /Continue with Google/i }).first().click();
    },
    async setOffline(off) {
      offline = off;
    },
    async reload() {
      await page.reload();
    },
    async restart() {
      await page.reload();
      return device;
    },
    async shot(name) {
      await page.screenshot({ path: path.join(OUT, `web-${safeName(name)}.png`) });
    },
    async close() {
      await browser.close().catch(() => {});
    },
  };
  return device;
}

module.exports = { makeCtx, openWindows, openAndroid, openWeb, record, results, sleep, OUT };
