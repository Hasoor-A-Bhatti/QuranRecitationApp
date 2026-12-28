import { handleR2AudioHttp } from '../lib/r2Presign.mjs';

export default async function handler(req, res) {
  await handleR2AudioHttp(req, res);
}
