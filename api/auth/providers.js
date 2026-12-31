import { applyCapacitorCors, handleCapacitorPreflight, providerConfigured } from '../../lib/webAuth.mjs';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').json({ error: 'Method not allowed' });
  return res.status(200).json({ providers: { apple: providerConfigured('apple'), google: providerConfigured('google'), microsoft: providerConfigured('microsoft') } });
}
