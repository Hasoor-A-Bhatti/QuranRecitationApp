import { DeletedAccountError, ProfileValidationError, readUserProfile, writeUserProfile } from '../../lib/userStore.mjs';
import { csrfOkay, prepareUserRequest, requireUser } from '../../lib/userApiAuth.mjs';
export default async function handler(req, res) {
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
