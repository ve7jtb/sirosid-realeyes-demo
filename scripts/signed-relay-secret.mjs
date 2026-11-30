import fs from 'node:fs';
import crypto from 'node:crypto';
export function relayToken() {
  const dir = new URL('../private/', import.meta.url);
  const file = new URL('signed-relay-token', dir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  const token = fs.readFileSync(file, 'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid local relay secret');
  return token;
}
