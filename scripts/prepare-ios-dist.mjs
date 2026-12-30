import { rm } from 'node:fs/promises';
import path from 'node:path';

const nativeRoot = path.resolve('ios/App/App/public');
const loginDirectories = [path.resolve('dist/login'), path.resolve(nativeRoot, 'login')];
for (const loginDirectory of loginDirectories) {
  if (path.basename(loginDirectory) !== 'login' || ![path.resolve('dist'), nativeRoot].includes(path.dirname(loginDirectory))) {
    throw new Error('Refusing to remove an unexpected iOS build path');
  }
  await rm(loginDirectory, { recursive: true, force: true });
}
console.log('Removed the website-only login page from the Capacitor build input and generated native bundle.');
