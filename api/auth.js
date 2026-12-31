import {
  appleNativeHandler,
  callbackAppleHandler,
  callbackGoogleHandler,
  callbackMicrosoftHandler,
  iosExchangeHandler,
  loginHandler,
  logoutHandler,
  providersHandler,
  sessionHandler,
} from '../lib/authHandlers.mjs';

const ROUTES = new Map([
  ['login', loginHandler],
  ['callback', callbackGoogleHandler],
  ['callback/google', callbackGoogleHandler],
  ['callback/microsoft', callbackMicrosoftHandler],
  ['callback/apple', callbackAppleHandler],
  ['providers', providersHandler],
  ['session', sessionHandler],
  ['logout', logoutHandler],
  ['ios-exchange', iosExchangeHandler],
  ['apple-native', appleNativeHandler],
]);

function normalizeRoute(value) {
  const raw = Array.isArray(value) ? value.join('/') : typeof value === 'string' ? value : '';
  return raw.replace(/^\/+|\/+$/g, '');
}

function resolveAuthRoute(req) {
  const parsed = new URL(req.url || '/api/auth', 'http://localhost');
  const fromQuery = req.query?.__route ?? parsed.searchParams.get('__route');
  let route = normalizeRoute(fromQuery);
  if (!route) {
    const match = parsed.pathname.match(/^\/api\/auth\/(.+)$/);
    if (match) {
      try { route = normalizeRoute(decodeURIComponent(match[1])); }
      catch { route = ''; }
    }
  }
  if (typeof req.url === 'string' && parsed.searchParams.has('__route')) {
    parsed.searchParams.delete('__route');
    const search = parsed.searchParams.toString();
    req.url = `/api/auth${route ? `/${route}` : ''}${search ? `?${search}` : ''}`;
  }
  return route;
}

export default async function handler(req, res) {
  const route = resolveAuthRoute(req);
  const target = ROUTES.get(route);
  if (!target) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(404).json({ error: 'Not found' });
  }
  return target(req, res);
}
