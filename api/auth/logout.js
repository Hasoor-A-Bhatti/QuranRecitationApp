import { handleLogoutHttp } from '../../lib/googleAuth.mjs';

export default function handler(req, res) {
  handleLogoutHttp(req, res);
}
