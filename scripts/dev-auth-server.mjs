import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import login from '../api/auth/login.js';
import googleCallback from '../api/auth/callback.js';
import microsoftCallback from '../api/auth/callback/microsoft.js';
import appleCallback from '../api/auth/callback/apple.js';
import providers from '../api/auth/providers.js';
import iosExchange from '../api/auth/ios-exchange.js';
import appleNative from '../api/auth/apple-native.js';
import session from '../api/auth/session.js';
import logout from '../api/auth/logout.js';
import profile from '../api/user/profile.js';
import account from '../api/user/account.js';
import { signCookie } from '../lib/webAuth.mjs';

async function loadLocalEnv() {
  let source;
  try { source = await readFile('.env.local', 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    process.env[match[1]] = value;
  }
}
await loadLocalEnv();
if (process.env.VERCEL === '1') throw new Error('The full local dev server is disabled on Vercel');
const host = '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const dist = resolve('dist');
const routes = new Map([
  ['GET /api/auth/login', login], ['GET /api/auth/callback', googleCallback], ['POST /api/auth/callback/apple', appleCallback],
  ['GET /api/auth/callback/microsoft', microsoftCallback], ['GET /api/auth/providers', providers], ['OPTIONS /api/auth/providers', providers], ['GET /api/auth/session', session], ['OPTIONS /api/auth/session', session],
  ['GET /api/auth/logout', logout], ['POST /api/auth/logout', logout], ['OPTIONS /api/auth/logout', logout], ['POST /api/auth/ios-exchange', iosExchange], ['OPTIONS /api/auth/ios-exchange', iosExchange], ['POST /api/auth/apple-native', appleNative], ['OPTIONS /api/auth/apple-native', appleNative],
  ['GET /api/user/profile', profile], ['PUT /api/user/profile', profile], ['OPTIONS /api/user/profile', profile], ['DELETE /api/user/account', account], ['OPTIONS /api/user/account', account],
]);
function apiResponse(res) {
  return {
    setHeader(name, value) { res.setHeader(name, value); return this; },
    status(code) { res.statusCode = code; return this; },
    send(body = '') { res.end(body); return this; },
    json(body) { if (!res.hasHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); return this; },
    end() { res.end(); return this; },
    redirect(status, location) { res.statusCode = status; res.setHeader('Location', location); res.end(); return this; },
  };
}
const server = createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://${host}:${port}`);
  if (url.pathname.startsWith('/api/')) {
    response.setHeader('Cache-Control', 'no-store');
    if (url.pathname === '/api/auth/dev-preview') {
      if (request.method !== 'GET' || process.env.ALLOW_LOCAL_DEV_LOGIN !== '1' || process.env.VERCEL === '1' || request.socket.remoteAddress !== '127.0.0.1') { response.writeHead(404).end(); return; }
      const provider = url.searchParams.get('provider');
      if (!['apple', 'google', 'microsoft'].includes(provider)) { response.writeHead(400).end('Invalid provider'); return; }
      const secret = process.env.AUTH_SESSION_SECRET;
      if (!secret || secret.length < 32) { response.writeHead(503).end('Set AUTH_SESSION_SECRET to at least 32 characters'); return; }
      const sub = `local-preview-${provider}`;
      const issuedAt = Math.floor(Date.now() / 1000);
      const cookie = await signCookie({ typ: 'session', provider, sub, userId: `${provider}:${sub}`, iat: issuedAt, iatMs: Date.now(), email_verified: provider === 'google', user: { email: `preview@${provider}.local`, name: `${provider[0].toUpperCase()}${provider.slice(1)} Preview`, picture: '' }, exp: issuedAt + 3600 }, secret);
      response.writeHead(302, { 'Set-Cookie': `ms_session=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600`, Location: '/' }).end(); return;
    }
    const handler = routes.get(`${request.method} ${url.pathname}`);
    if (!handler) { response.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"Not found"}'); return; }
    const chunks = [];
    let size = 0;
    for await (const chunk of request) { size += chunk.length; if (size > 1_000_000) { response.writeHead(413).end(); return; } chunks.push(chunk); }
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = undefined;
    if (raw) {
      if ((request.headers['content-type'] || '').includes('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(raw));
      else { try { body = JSON.parse(raw); } catch { body = raw; } }
    }
    const req = { method: request.method, url: request.url, headers: request.headers, body };
    try { await handler(req, apiResponse(response)); }
    catch (error) { if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); if (!response.writableEnded) response.end(JSON.stringify({ error: 'Internal server error' })); console.error('API handler failed:', error.message); }
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { response.writeHead(400).end(); return; }
  if (pathname.includes('..') || pathname.includes('\\')) { response.writeHead(400).end(); return; }
  let target = resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!target.startsWith(dist + sep) && target !== resolve(dist, 'index.html')) { response.writeHead(403).end(); return; }
  try {
    if ((await stat(target)).isDirectory()) target = resolve(target, 'index.html');
    const data = await readFile(target);
    const type = ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' })[extname(target)] || 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type }); response.end(data);
  } catch { response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); }
});
server.listen(port, host, () => console.log(`Minnatus Samee local full-stack preview: http://localhost:${port}`));
