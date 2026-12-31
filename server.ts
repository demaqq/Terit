import express from 'express';
import compression from 'compression';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { apiRouter } from './server/apiRouter';
import { addSiteUrlTags, robotsTxt, siteUrlFrom, sitemapXml } from './server/seo';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
  // Only directives that cannot block the app's own scripts, styles, fonts or Firebase calls.
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
  // Behind Cloud Run / a proxy the page is https; tell browsers to keep using https.
  if (req.header('x-forwarded-proto') === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// gzip/deflate responses: JS and CSS shrink by roughly 70% on the wire.
app.use(compression());

// The packaged Android and Windows apps are served from their own local origin and call this
// server across origins. Requests still need a Firebase ID token.
const appOrigins = new Set([
  'https://localhost', // Android (Capacitor)
  'http://127.0.0.1:47321', // Windows (electron/main.cjs)
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean),
]);
app.use('/api', (req, res, next) => {
  const origin = req.header('origin');
  res.vary('Origin');
  if (origin && appOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

// API endpoints
app.use('/api', apiRouter);
// An unknown API address answers with a JSON 404, not the app's page with 200, so callers see the mistake.
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// Serve static assets from dist in production
const distPath = path.basename(__dirname) === 'dist'
  ? __dirname
  : path.resolve(__dirname, 'dist');
// The public site address (for canonical/og:url, robots.txt and sitemap.xml). PUBLIC_SITE_URL wins;
// AI Studio sets APP_URL to the hosted address. Without either, no absolute links are added.
const siteUrl = siteUrlFrom(process.env.PUBLIC_SITE_URL || process.env.APP_URL);
app.get('/robots.txt', (_req, res) => res.type('text/plain').send(robotsTxt(siteUrl)));
app.get('/sitemap.xml', (_req, res) => {
  if (!siteUrl) return res.status(404).type('text/plain').send('Not found.');
  return res.type('application/xml').send(sitemapXml(siteUrl));
});

// Hashed build files never change, so browsers may keep them for a year; index.html must
// always be revalidated so a new deploy is picked up immediately.
app.use(
  '/assets',
  express.static(path.join(distPath, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false })
);
// The page itself: "/" is the public sign-in page (indexable); any other address that falls back to
// the app is the same page again, so search engines are told not to index it.
let indexHtml: string | null = null;
function sendIndex(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    indexHtml ??= addSiteUrlTags(fs.readFileSync(path.join(distPath, 'index.html'), 'utf8'), siteUrl);
  } catch (err) {
    return next(err);
  }
  res.setHeader('Cache-Control', 'no-cache');
  if (req.path !== '/') res.setHeader('X-Robots-Tag', 'noindex');
  return res.type('html').send(indexHtml);
}
app.get(['/', '/index.html'], sendIndex);

app.use(
  express.static(distPath, {
    index: false,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('native-sign-in.html')) res.setHeader('X-Robots-Tag', 'noindex');
      // The page and the service worker must always be revalidated so updates reach users.
      if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

// Fallback to index.html for SPA
app.get('*', sendIndex);

// Errors (bad JSON, body too large, missing build file) answer with a short message. Express's
// default page prints the stack trace and server file paths unless NODE_ENV is "production".
app.use((err: { status?: number; statusCode?: number; expose?: boolean; message?: string }, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  const status = Number(err.status || err.statusCode) || 500;
  if (status >= 500) console.error(err);
  const message = status === 404 ? 'Not found.' : status < 500 && err.expose ? String(err.message) : status < 500 ? 'Bad request.' : 'Server error.';
  if (req.path.startsWith('/api')) return res.status(status).json({ error: message });
  return res.status(status).type('text/plain').send(message);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on port ${PORT}`);
});
