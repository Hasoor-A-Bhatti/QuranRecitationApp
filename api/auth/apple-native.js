import { applyCapacitorCors, createAppleClientSecret, handleCapacitorPreflight, isAllowedProviderAccount, sha256Hex, signCookie, verifyAppleIdentityToken } from '../../lib/webAuth.mjs';
import { isUserDeleted, saveAppleRefreshToken } from '../../lib/userStore.mjs';

function displayName(value) {
  const given = typeof value?.givenName === 'string' ? value.givenName.trim() : '';
  const family = typeof value?.familyName === 'string' ? value.familyName.trim() : '';
  return [given, family].filter(Boolean).join(' ').slice(0, 200);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'POST') return res.status(405).setHeader('Allow', 'POST, OPTIONS').json({ error: 'Method not allowed' });
  const secret = process.env.AUTH_SESSION_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) return res.status(503).json({ error: 'Sign-in is not configured' });
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid request body' }); }
  if (typeof body?.identityToken !== 'string' || typeof body?.nonce !== 'string' || !body.nonce.trim()) return res.status(400).json({ error: 'Identity token and nonce are required' });
  if (body.authorizationCode !== undefined && (typeof body.authorizationCode !== 'string' || !body.authorizationCode || body.authorizationCode.length > 4096)) return res.status(400).json({ error: 'Invalid Apple authorization code' });
  try {
    const configured = String(process.env.APPLE_BUNDLE_ID || 'com.minnatussamee.app').split(',').map((value) => value.trim()).filter(Boolean);
    const nonceHash = await sha256Hex(body.nonce);
    const claims = await verifyAppleIdentityToken(body.identityToken, configured, fetch);
    if (claims.nonce !== nonceHash) return res.status(401).json({ error: 'Apple nonce did not match' });
    if (!isAllowedProviderAccount('apple', { email: claims.email, email_verified: claims.email_verified }, process.env)) return res.status(403).json({ error: 'This account is not allowed' });
    const userId = `apple:${claims.sub}`;
    const now = Math.floor(Date.now() / 1000);
    const nowMs = Date.now();
    if (await isUserDeleted(userId, nowMs)) return res.status(401).json({ error: 'This account was deleted. Sign in again to create a fresh profile.' });
    const user = { email: typeof claims.email === 'string' ? claims.email.toLowerCase() : '', name: displayName(body.fullName), picture: '', provider: 'apple', userId };
    const nativeClientId = String(process.env.APPLE_BUNDLE_ID || 'com.minnatussamee.app').split(',')[0].trim();
    const appleSigningReady = Boolean(process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
    if (body.authorizationCode && appleSigningReady) {
      let tokenResponse;
      try {
        const clientSecret = await createAppleClientSecret({ ...process.env, APPLE_CLIENT_ID: nativeClientId });
        tokenResponse = await fetch('https://appleid.apple.com/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ client_id: nativeClientId, client_secret: clientSecret, code: body.authorizationCode, grant_type: 'authorization_code' }) });
      } catch { return res.status(503).json({ error: 'Apple authorization is temporarily unavailable' }); }
      if (!tokenResponse.ok) return res.status(503).json({ error: 'Apple authorization is temporarily unavailable' });
      const tokenData = await tokenResponse.json().catch(() => ({}));
      if (typeof tokenData.refresh_token === 'string') {
        try { await saveAppleRefreshToken({ ...user, sessionIat: now, sessionIatMs: nowMs }, tokenData.refresh_token, nativeClientId); }
        catch { return res.status(503).json({ error: 'Account storage is temporarily unavailable' }); }
      }
    }
    const token = await signCookie({ typ: 'session', provider: 'apple', sub: claims.sub, userId, iat: now, iatMs: nowMs, email_verified: claims.email_verified === true || claims.email_verified === 'true', user, exp: now + 30 * 24 * 60 * 60 }, secret);
    return res.status(200).json({ token, expiresAt: new Date((now + 30 * 24 * 60 * 60) * 1000).toISOString(), user });
  } catch (error) {
    if (error?.code === 'AUTH_PROVIDER_UNAVAILABLE' || error?.code === 'FIRESTORE_UNAVAILABLE') return res.status(503).json({ error: 'Sign-in is temporarily unavailable' });
    if (error instanceof Error && /Firestore|database|temporarily unavailable|storage failed/i.test(error.message)) return res.status(503).json({ error: 'Account storage is temporarily unavailable' });
    return res.status(401).json({ error: 'Apple identity token is invalid' });
  }
}
