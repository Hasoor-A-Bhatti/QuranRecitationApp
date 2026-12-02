import { handleGoogleSignInHttp } from '../../lib/googleAuth.mjs';

export default async function handler(req, res) {
  await handleGoogleSignInHttp(req, res);
}
