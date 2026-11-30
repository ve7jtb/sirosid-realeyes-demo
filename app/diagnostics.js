import initEngine from '/engine2/engine_adapter_wasm.js';
import initProver, { ZkpProvers } from '/presenter/siros_zkp_req_wasm.js';
const out = document.getElementById('results');
out.textContent = `Origin: ${location.origin}\nSecure context: ${isSecureContext}\nCross-origin isolated: ${crossOriginIsolated}\nBrowser: ${navigator.userAgent}\n`;
async function check(name, fn) {
  try { const result = await fn(); out.textContent += `PASS: ${name}${result ? ' — ' + result : ''}\n`; }
  catch (error) { out.textContent += `FAIL: ${name} — ${error.message || JSON.stringify(error)}\n`; }
}
await check('localStorage read/write', () => {
  const key = 'iwa-diagnostic-' + crypto.randomUUID();
  try { localStorage.setItem(key, 'test'); if (localStorage.getItem(key) !== 'test') throw Error('Read mismatch'); }
  finally { localStorage.removeItem(key); }
});
await check('Wallet engine WASM initialization', () => initEngine({ module_or_path: '/engine2/engine_adapter_wasm_bg.wasm' }).then(() => undefined));
await check('ZK prover WASM initialization', () => initProver({ module_or_path: '/presenter/siros_zkp_req_wasm_bg.wasm' }).then(() => undefined));
await check('Longfellow circuit pin and decompression', async () => {
  const response = await fetch('/circuits/mdoc-circuits.zst');
  if (!response.ok) throw Error('HTTP ' + response.status);
  const prover = new ZkpProvers();
  try { prover.loadLongfellow(new Uint8Array(await response.arrayBuffer())); } finally { prover.free(); }
});
await check('Bundled QR decoder', async () => {
  const mod = await import('/jsqr.mjs');
  if (typeof mod.default !== 'function') throw Error('Decoder export missing');
});
await check('Issuer metadata API (CORS)', async () => {
  const response = await fetch('https://sirosid-realeyes-mini-wallet.fly.dev/api/issuer/.well-known/openid-credential-issuer', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const metadata = await response.json();
  if (!metadata.credential_issuer) throw Error('Missing credential_issuer');
});
out.textContent += '\nChecks complete. Proof generation still requires a demo credential.\n';
