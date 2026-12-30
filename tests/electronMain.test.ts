// Windows app (electron/main.cjs): the local file server and the window's link handling, run with a
// stand-in for the electron module (no Electron binary needed). Uses port 47321 like the real app.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const opened: string[] = [];
const windowEvents: Record<string, (...args: any[]) => void> = {};
const appEvents: Record<string, (...args: any[]) => void> = {};
let openHandler: (d: { url: string }) => { action: string } = () => ({ action: 'allow' });

const fakeElectron = {
  app: {
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    on: (name: string, fn: (...args: any[]) => void) => (appEvents[name] = fn),
    quit: () => {},
  },
  BrowserWindow: class {
    webContents = {
      on: (name: string, fn: (...args: any[]) => void) => (windowEvents[name] = fn),
      setWindowOpenHandler: (fn: typeof openHandler) => (openHandler = fn),
    };
    on() {}
    loadURL() {}
  },
  shell: { openExternal: async (url: string) => void opened.push(url) },
  session: { defaultSession: { setPermissionRequestHandler: () => {} } },
  ipcMain: { removeHandler: () => {}, handle: () => {} },
  dialog: { showErrorBox: () => {} },
};

const ModuleAny = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
const originalLoad = ModuleAny._load;
const originalCreateServer = http.createServer;
let appServer: http.Server | null = null;

before(async () => {
  ModuleAny._load = function (request: string, ...rest: unknown[]) {
    return request === 'electron' ? fakeElectron : originalLoad.call(this, request, ...rest);
  };
  (http as any).createServer = (...args: any[]) => (appServer = (originalCreateServer as any)(...args));
  require(path.join(here, '..', 'electron', 'main.cjs'));
  // createWindow runs after whenReady() and the server's listen callback.
  for (let i = 0; i < 50 && !windowEvents['will-navigate']; i++) await new Promise((r) => setTimeout(r, 20));
});

after(() => {
  ModuleAny._load = originalLoad;
  (http as any).createServer = originalCreateServer;
  appServer?.close();
});

function request(pathname: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: 47321, path: pathname, method, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('every answer carries the security headers', async () => {
  const res = await request('/');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(String(res.headers['content-security-policy']), /frame-ancestors 'none'/);
  // With or without a build in dist/, the server answers instead of crashing.
  assert.ok([200, 404].includes(res.status));
});

test('a request for another host name (DNS rebinding) gets nothing', async () => {
  assert.equal((await request('/', { Host: 'evil.example:47321' })).status, 421);
  assert.equal((await request('/', { Host: 'localhost:47321' })).status, 421);
});

test('bad paths and methods are refused', async () => {
  assert.equal((await request('/%E0%A4%A')).status, 400);
  assert.equal((await request('/', {}, 'PUT')).status, 405);
  const traversal = await request('/..%2f..%2f..%2fetc%2fpasswd');
  assert.ok(!traversal.body.includes('root:'));
});

test('the window never loads another site; web links open in the normal browser', () => {
  const navigate = (url: string) => {
    let blocked = false;
    windowEvents['will-navigate']({ preventDefault: () => (blocked = true) }, url);
    return blocked;
  };
  assert.equal(navigate('http://127.0.0.1:47321/#inventory'), false);
  assert.equal(navigate('https://t.me/terit'), true);
  assert.ok(opened.includes('https://t.me/terit'));
  const count = opened.length;
  assert.equal(navigate('file:///C:/Windows/System32/calc.exe'), true);
  assert.equal(opened.length, count, 'file: addresses are not opened at all');
  assert.equal(navigate('http://127.0.0.1:47321.evil.example/'), true, 'a look-alike address is not the app');
  assert.equal(openHandler({ url: 'javascript:alert(1)' }).action, 'deny');
  assert.ok(!opened.includes('javascript:alert(1)'));
});

test('<webview> tags are refused', () => {
  let refused = false;
  appEvents['web-contents-created']({}, {
    on: (name: string, fn: (e: { preventDefault: () => void }) => void) => {
      if (name === 'will-attach-webview') fn({ preventDefault: () => (refused = true) });
    },
  });
  assert.ok(refused);
});
