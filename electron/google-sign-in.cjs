// Google sign-in for the Windows app. Google does not allow its sign-in page inside app windows,
// so it opens in the person's normal browser and comes back through a one-time local address
// (OAuth for installed apps: loopback redirect, PKCE and state). Returns a Google ID token.
const http = require('http');
const crypto = require('crypto');

const TIMEOUT_MS = 5 * 60 * 1000;
const b64url = (buf) => buf.toString('base64url');

const page = (title, text) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>Terit</title><body style="font-family:system-ui,sans-serif;background:#E2E6EC;color:#0f172a;display:grid;place-items:center;min-height:90vh;text-align:center"><main><h1 style="font-size:22px">${title}</h1><p>${text}</p></main></body></html>`;

const fail = (code, message) => Object.assign(new Error(message || code), { code });

let cancelCurrent = null;

/** @param {{clientId:string, clientSecret?:string, authUrl?:string, tokenUrl?:string}} config */
async function signInWithGoogle(config, { openExternal, fetch, timeoutMs = TIMEOUT_MS }) {
  if (!config?.clientId) throw fail('not-configured');
  // Pressing the button again starts over, e.g. after closing the browser tab.
  cancelCurrent?.();

  const verifier = b64url(crypto.randomBytes(32));
  const state = b64url(crypto.randomBytes(16));
  const server = http.createServer();
  let timer;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const redirectUri = `http://127.0.0.1:${server.address().port}`;
    const answer = new Promise((resolve, reject) => {
      cancelCurrent = () => reject(fail('restarted'));
      timer = setTimeout(() => reject(fail('cancelled', 'timed out')), timeoutMs);
      server.on('request', (req, res) => {
        const params = new URL(req.url || '/', redirectUri).searchParams;
        const reply = (status, html) => {
          res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
          res.end(html);
        };
        // Anything without our secret state (favicon, other programs) is ignored.
        if (params.get('state') !== state) return reply(404, page('Terit', 'Nothing here.'));
        if (params.get('code')) {
          reply(200, page('You can go back to Terit', 'You can close this tab.'));
          resolve(params.get('code'));
        } else {
          reply(200, page('Sign-in was cancelled', 'Go back to Terit to try again.'));
          reject(params.get('error') === 'access_denied' ? fail('cancelled') : fail('failed', params.get('error') || 'no code'));
        }
      });
    });
    answer.catch(() => {}); // it can be cancelled while the browser is still opening

    const url = new URL(config.authUrl || 'https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
      code_challenge_method: 'S256',
      state,
      prompt: 'select_account',
    }).toString();
    await openExternal(url.toString());

    const code = await answer;
    const res = await fetch(config.tokenUrl || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
        code,
        code_verifier: verifier,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }).toString(),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.id_token) throw fail('failed', body.error_description || body.error || `HTTP ${res.status}`);
    return body.id_token;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

module.exports = { signInWithGoogle };
