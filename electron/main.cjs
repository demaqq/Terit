// Terit for Windows: an Electron window around the built web app (dist/). A tiny local
// server serves the app over http://127.0.0.1 so absolute paths, offline storage and the
// camera work exactly as in the browser. Copilot uses the hosted API set at build time.
const { app, BrowserWindow, shell, session } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIST = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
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
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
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
    server.listen(47321, '127.0.0.1', () => resolve('http://127.0.0.1:47321'));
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
    webPreferences: { contextIsolation: true, sandbox: true },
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
  win.loadURL(url);
}

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else {
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
