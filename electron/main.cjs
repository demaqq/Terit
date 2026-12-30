// Terit for Windows: an Electron window around the built web app (dist/). A tiny local
// server serves the app over http://127.0.0.1 so absolute paths, offline storage and the
// camera work exactly as in the browser. Copilot uses the hosted API set at build time.
const { app, BrowserWindow, shell, session, ipcMain } = require('electron');
const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIST = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

// Google sign-in: Google does not allow signing in inside an app window, so the app opens the
// normal web browser on its own page (native-sign-in.html, served below). That page signs in
// with Google and posts the Google tokens back here with a one-time code; the app window then
// signs in to Firebase with them. Only one sign-in can wait at a time, for 5 minutes.
const ORIGIN = 'http://127.0.0.1:47321';
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
let pendingSignIn = null; // { nonce, resolve, reject, timer }
let mainWindow = null;

function endPendingSignIn(error, tokens) {
  const p = pendingSignIn;
  if (!p) return;
  pendingSignIn = null;
  clearTimeout(p.timer);
  if (error) p.reject(error);
  else p.resolve(tokens);
}

function handleSignInPost(req, res) {
  const fail = (status) => {
    res.writeHead(status, { 'Content-Type': 'text/plain' });
    res.end();
  };
  // Only the page served by this app may answer, and only as JSON (no simple cross-site forms).
  if (req.headers.origin !== ORIGIN || !String(req.headers['content-type'] || '').startsWith('application/json')) return fail(403);
  let body = '';
  let tooBig = false;
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 64 * 1024) {
      tooBig = true;
      fail(413);
      req.destroy();
    }
  });
  req.on('end', () => {
    if (tooBig) return;
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return fail(400);
    }
    const p = pendingSignIn;
    const given = Buffer.from(String(data?.nonce || ''));
    const expected = Buffer.from(p ? p.nonce : '');
    if (!p || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return fail(410);
    const idToken = typeof data.idToken === 'string' ? data.idToken : null;
    const accessToken = typeof data.accessToken === 'string' ? data.accessToken : null;
    if (!idToken && !accessToken) return fail(400);
    res.writeHead(204);
    res.end();
    endPendingSignIn(null, { idToken, accessToken });
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// Sent with every file: no other site may frame the app, and no plugins or <base> tricks.
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
      // Only answer requests made to this address. A web page that points its own domain name at
      // 127.0.0.1 (DNS rebinding) sends a different Host and gets nothing.
      if (req.headers.host !== ORIGIN.slice('http://'.length)) {
        res.writeHead(421);
        return res.end();
      }
      if (req.method === 'POST' && (req.url || '').split('?')[0] === '/__terit-native-auth') return handleSignInPost(req, res);
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        return res.end();
      }
      let urlPath;
      try {
        urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      } catch {
        res.writeHead(400);
        return res.end();
      }
      let file = path.normalize(path.join(DIST, urlPath));
      if (file !== DIST && !file.startsWith(DIST + path.sep)) {
        res.writeHead(403);
        return res.end();
      }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
      const stream = fs.createReadStream(file);
      // A missing or unreadable file answers 404 instead of crashing the app's main process.
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(404);
        res.end();
      });
      stream.on('open', () => {
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        stream.pipe(res);
      });
    });
    // A fixed port keeps the origin (and so the saved data) the same between launches.
    server.on('error', (err) => {
      const { dialog } = require('electron');
      dialog.showErrorBox(
        'Terit could not start',
        `Another program is using port 47321 (${err.code}). Close it or restart the computer, then open Terit again.`
      );
      app.quit();
    });
    server.listen(47321, '127.0.0.1', () => resolve(ORIGIN));
  });
}

async function createWindow() {
  const url = await startServer();
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 380,
    title: 'Terit',
    backgroundColor: '#E2E6EC',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  mainWindow = win;
  win.on('closed', () => {
    mainWindow = null;
    endPendingSignIn(new Error('Sign-in cancelled: the window was closed'));
  });
  ipcMain.removeHandler('terit:google-sign-in');
  ipcMain.handle('terit:google-sign-in', (event) => {
    if (event.sender !== win.webContents || !String(event.senderFrame?.url || '').startsWith(url + '/')) throw new Error('Not allowed');
    // A new press replaces a sign-in that was never finished.
    endPendingSignIn(new Error('Sign-in cancelled: started again'));
    const nonce = crypto.randomBytes(24).toString('hex');
    return new Promise((resolve, reject) => {
      pendingSignIn = {
        nonce,
        resolve,
        reject,
        timer: setTimeout(() => endPendingSignIn(new Error('Sign-in timed out')), SIGN_IN_TIMEOUT_MS),
      };
      shell.openExternal(`${url}/native-sign-in.html#n=${nonce}`).catch((err) => endPendingSignIn(err));
    });
  });
  // Camera for the barcode scanner and receipt photos; nothing else.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  // Links to other sites (Telegram, help) open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (!target.startsWith(url + '/') && target !== url) {
      // Only ordinary web, Telegram and mail links; never file: or other program-launching schemes.
      if (/^(https?:|tg:|mailto:)/i.test(target)) shell.openExternal(target);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
  // The app window itself never leaves the app: a link or redirect to another site opens in the
  // normal browser instead of loading that site inside Terit (with Terit's camera permission).
  win.webContents.on('will-navigate', (event, target) => {
    if (target.startsWith(url + '/') || target === url) return;
    event.preventDefault();
    if (/^(https?:|tg:|mailto:)/i.test(target)) shell.openExternal(target);
  });
  win.loadURL(url);
}

// No <webview> tags: they could load other sites with their own settings.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else {
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
