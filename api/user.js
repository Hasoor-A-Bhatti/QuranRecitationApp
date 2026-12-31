import { accountHandler, profileHandler } from '../lib/userHandlers.mjs';

const ROUTES = new Map([
  ['profile', profileHandler],
  ['account', accountHandler],
]);

function normalizeRoute(value) {
  const raw = Array.isArray(value) ? value.join('/') : typeof value === 'string' ? value : '';
  return raw.replace(/^\/+|\/+$/g, '');
}

function resolveUserRoute(req) {
  const parsed = new URL(req.url || '/api/user', 'http://localhost');
  const fromQuery = req.query?.__route ?? parsed.searchParams.get('__route');
  let route = normalizeRoute(fromQuery);
  if (!route) {
    const match = parsed.pathname.match(/^\/api\/user\/(.+)$/);
    if (match) {
      try { route = normalizeRoute(decodeURIComponent(match[1])); }
      catch { route = ''; }
    }
  }
  if (typeof req.url === 'string' && parsed.searchParams.has('__route')) {
    parsed.searchParams.delete('__route');
    const search = parsed.searchParams.toString();
    req.url = `/api/user${route ? `/${route}` : ''}${search ? `?${search}` : ''}`;
  }
  return route;
}

export default async function handler(req, res) {
  const route = resolveUserRoute(req);
  const target = ROUTES.get(route);
  if (!target) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(404).json({ error: 'Not found' });
  }
  return target(req, res);
}
