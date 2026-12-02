import { handleAuthMeHttp } from '../../lib/googleAuth.mjs';

export default function handler(req, res) {
  handleAuthMeHttp(req, res);
}
