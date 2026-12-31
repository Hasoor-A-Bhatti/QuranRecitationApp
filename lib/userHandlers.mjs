import { DeletedAccountError, ProfileValidationError, deleteUserProfile, getAppleRefreshToken, readUserProfile, writeUserProfile } from './userStore.mjs';
import { csrfOkay, prepareUserRequest, requireUser } from './userApiAuth.mjs';
import { authCookieAttributes, createAppleClientSecret, requestUrlForAuth } from './webAuth.mjs';

export async function profileHandler(req, res) {
  if (prepareUserRequest(req, res)) return res;
  if (req.method !== 'GET' && req.method !== 'PUT') return res.status(405).setHeader('Allow', 'GET, PUT').json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return res;
  try {
    if (req.method === 'GET') { const stored = await readUserProfile(user); return res.status(200).json({ user, profile: stored.profile, storage: stored.storage, persisted: stored.persisted }); }
    if (!csrfOkay(req)) return res.status(403).json({ error: 'CSRF check failed' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !['profile', 'replace'].includes(key)) || (typeof body.replace !== 'undefined' && typeof body.replace !== 'boolean')) return res.status(400).json({ error: 'Invalid request body' });
    const stored = await writeUserProfile(user, body.profile, body.replace === true);
    return res.status(200).json({ user, profile: stored.profile, storage: stored.storage, persisted: stored.persisted });
  } catch (error) {
    if (error instanceof DeletedAccountError) return res.status(401).json({ error: error.message });
    const invalid = error instanceof ProfileValidationError || error instanceof SyntaxError;
    return res.status(invalid ? 400 : 503).json({ error: invalid ? error.message : 'Profile storage is temporarily unavailable' });
  }
}

export async function accountHandler(req, res) {
  if (prepareUserRequest(req, res)) return res;
  if (req.method !== 'DELETE') return res.status(405).setHeader('Allow', 'DELETE').json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return res;
  if (!csrfOkay(req)) return res.status(403).json({ error: 'CSRF check failed' });
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { return res.status(400).json({ error: 'Invalid request body' }); }
  if (body?.confirm !== 'DELETE') return res.status(400).json({ error: 'Confirmation required' });
  try {
    const appleRefreshToken = await getAppleRefreshToken(user.userId);
    const appleClientId = appleRefreshToken?.clientId || process.env.APPLE_CLIENT_ID || String(process.env.APPLE_BUNDLE_ID || '').split(',')[0].trim();
    const appleSigningReady = Boolean(process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY && appleClientId);
    let appleRevokeWarning = false;
    if (appleRefreshToken?.token && appleSigningReady) {
      let clientSecret = null;
      try {
        clientSecret = await createAppleClientSecret({ ...process.env, APPLE_CLIENT_ID: appleClientId });
      } catch {
        console.warn('Apple client secret could not be signed; proceeding with account deletion.');
        appleRevokeWarning = true;
      }
      if (clientSecret) {
        const response = await fetch('https://appleid.apple.com/auth/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ client_id: appleClientId, client_secret: clientSecret, token: appleRefreshToken.token, token_type_hint: 'refresh_token' }) });
        if (!response.ok) {
          if (response.status >= 400 && response.status < 500 && response.status !== 429) {
            console.warn(`Apple authorization revoke returned ${response.status}; proceeding with account deletion.`);
            appleRevokeWarning = true;
          } else {
            return res.status(503).json({ error: 'Apple authorization could not be revoked yet. Please try again.' });
          }
        }
      }
    }
    await deleteUserProfile(user.userId);
    res.setHeader('Set-Cookie', `ms_session=; ${authCookieAttributes(req, requestUrlForAuth(req))}; Max-Age=0`);
    return res.status(200).json(appleRevokeWarning ? { deleted: true, appleRevokeWarning: true } : { deleted: true });
  }
  catch { return res.status(503).json({ error: 'Account deletion is temporarily unavailable' }); }
}
