import { next } from '@vercel/functions';
import { safeRelativeRedirect, verifyCookie } from './lib/webAuth.mjs';

export const config = {
  runtime: 'nodejs',
  matcher: ["/((?!api/r2-audio(?:/|$)|privacy(?:/|$)|support(?:/|$)|api/auth/|splash-logo\\.png$|icon-512\\.png$|apple-touch-icon\\.png$|manifest\\.webmanifest$|favicon\\.ico$).*)"],
};

const PUBLIC_EXACT = new Set([
  '/privacy', '/support', '/api/r2-audio', '/splash-logo.png', '/icon-512.png',
  '/apple-touch-icon.png', '/manifest.webmanifest', '/favicon.ico',
]);

export function isPublicPath(pathname) {
  return PUBLIC_EXACT.has(pathname) ||
    pathname.startsWith('/api/r2-audio/') ||
    pathname.startsWith('/privacy/') || pathname.startsWith('/support/') ||
    pathname.startsWith('/api/auth/');
}

export function isExcludedByMatcher(pathname) {
  return !new RegExp(`^${config.matcher[0]}$`).test(pathname);
}

function readCookie(header, name) {
  for (const part of (header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return '';
}

function needsHtmlRedirect(request, pathname) {
  if (/^\/(?:data|assets|audio)(?:\/|$)/.test(pathname)) return false;
  if ((request.headers.get('accept') || '').toLowerCase().includes('text/html')) return true;
  return !pathname.startsWith('/api/');
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  if (isPublicPath(pathname)) return next();

  const secret = process.env.AUTH_SESSION_SECRET;
  const token = readCookie(request.headers.get('cookie'), 'ms_session');
  const session = secret ? await verifyCookie(token, secret) : null;
  const signedIn = session?.typ === 'session' && session.email_verified === true;

  if (pathname === '/login' || pathname === '/login/') {
    if (signedIn) {
      const destination = new URL(safeRelativeRedirect(url.searchParams.get('next'), '/'), url.origin);
      return new Response(null, { status: 302, headers: { Location: destination.toString(), 'Cache-Control': 'no-store' } });
    }
    return next();
  }

  if (signedIn) return next();

  if (needsHtmlRedirect(request, pathname)) {
    const next = `${pathname}${url.search}`;
    const location = new URL('/login', url.origin);
    location.searchParams.set('next', next);
    return new Response(null, { status: 302, headers: { Location: location.toString(), 'Cache-Control': 'no-store' } });
  }

  return new Response(JSON.stringify({ error: 'Authentication required' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
