import { handleR2AudioHttp } from '../lib/r2Presign.mjs';

export default function handler(req, res) {
  handleR2AudioHttp(req, res);
}
