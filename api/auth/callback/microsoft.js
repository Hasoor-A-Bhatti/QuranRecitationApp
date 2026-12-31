import { authCallback } from '../../../lib/authCallback.mjs';
export default function handler(req, res) { return authCallback(req, res, 'microsoft'); }
