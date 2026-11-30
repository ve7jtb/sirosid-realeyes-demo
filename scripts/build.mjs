import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { BundleBuilder } from 'wbn';
import { WebBundleId, SignedWebBundle, NodeCryptoSigningStrategy } from 'wbn-sign';

process.chdir(new URL('..', import.meta.url).pathname);
process.umask(0o077);
fs.mkdirSync('private', { recursive: true });
fs.mkdirSync('build', { recursive: true });
if (!fs.existsSync('private/iwa-key.pem')) {
  fs.writeFileSync('private/iwa-key.pem', crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
}
const key = crypto.createPrivateKey(fs.readFileSync('private/iwa-key.pem'));
const origin = new WebBundleId(key).serializeWithIsolatedWebAppOrigin().replace(/\/$/, '');
fs.cpSync('upstream', 'app', { recursive: true });
// The engine creates a fixed fallback for absent host callbacks using
// Function(). IWA CSP forbids string compilation; preserve that exact fallback
// with static code, and fail closed if an upstream build requests another body.
const adapterPath = 'app/engine2/engine_adapter_wasm.js';
const dynamicFallback = 'const ret = new Function(getStringFromWasm0(arg0, arg1), getStringFromWasm0(arg2, arg3));';
const staticFallback = `const body = getStringFromWasm0(arg2, arg3);
            if (body !== "return Promise.reject(new Error('the page did not provide this host callback'))") {
                throw new Error('Unsupported dynamic engine helper in IWA');
            }
            const ret = function () { return Promise.reject(new Error('the page did not provide this host callback')); };`;
const adapter = fs.readFileSync(adapterPath, 'utf8');
if (!adapter.includes(dynamicFallback)) throw Error('Engine adapter changed; review its CSP compatibility');
fs.writeFileSync(adapterPath, adapter.replace(dynamicFallback, staticFallback));
let html = fs.readFileSync('app/index.html', 'utf8')
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<link rel="manifest" href="/.well-known/manifest.webmanifest">')
  .replace('/client.js?v=p5', '/client.js')
  .replace('<h1>Wallet</h1>', '<h1>SIROS Mini-wallet</h1><p style="text-align:center">IWA demo · <a href="/diagnostics.html">Check installation</a></p>');
fs.writeFileSync('app/index.html', html);
let client = fs.readFileSync('app/client.js', 'utf8');
client = client.replace('const ISSUER =', 'const API_BASE = "https://sirosid-realeyes-mini-wallet.fly.dev";\nconst ISSUER =');
client = client.replace('const url = rewritten(req.url);', 'const target = rewritten(req.url);\n  const url = target.startsWith("/api/") ? API_BASE + target : target;');
client = client.replaceAll('fetch("/api/', 'fetch(API_BASE + "/api/').replaceAll('fetch(`/api/', 'fetch(`${API_BASE}/api/');
fs.writeFileSync('app/client.js', client);
let scanner = fs.readFileSync('app/scan-modal.mjs', 'utf8').replace('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm', '/jsqr.mjs');
// Opening the paste/mint interface must not implicitly start the Mac camera.
scanner = scanner.replace('status.textContent = "starting the camera…";', 'status.textContent = "Paste a demo URI, or choose Start camera.";');
scanner = scanner.replace('  startCamera();', '  const start = styled(document.createElement("button"), "mw-start-camera", BUTTON_STYLE);\n  start.type = "button"; start.textContent = "Start camera";\n  status.after(start);\n  start.addEventListener("click", () => { start.disabled = true; startCamera(); });');
fs.writeFileSync('app/scan-modal.mjs', scanner);
fs.mkdirSync('app/.well-known', { recursive: true });
fs.writeFileSync('app/.well-known/manifest.webmanifest', JSON.stringify({
  id: '/', name: 'SIROS Mini-wallet IWA', short_name: 'SIROS Wallet', version: '0.1.0',
  start_url: '/', scope: '/', display: 'standalone',
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  permissions_policy: { camera: ['self'], 'cross-origin-isolated': ['self'] }
}, null, 2));
fs.writeFileSync('app/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="48" fill="#1c4587"/><rect x="40" y="68" width="176" height="120" rx="20" fill="white"/><path d="M152 110h64v44h-64z" fill="#1c4587"/><circle cx="174" cy="132" r="7" fill="white"/></svg>');
for (const file of ['diagnostics.html', 'diagnostics.js']) fs.copyFileSync('scripts/' + file, 'app/' + file);
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://sirosid-realeyes-mini-wallet.fly.dev https://sirosid-realeyes-siros-issuer.fly.dev https://sirosid-realeyes-siros-verifier.fly.dev; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'";
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.zst': 'application/octet-stream' };
const builder = new BundleBuilder('b2');
const inventory = [];
function walk(dir, relative = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = relative + '/' + entry.name;
    if (entry.isDirectory()) { walk(path.join(dir, entry.name), name); continue; }
    const data = fs.readFileSync(path.join(dir, entry.name));
    const type = types[path.extname(name)];
    if (!type) throw Error('Unknown asset type: ' + name);
    const headers = { 'Content-Type': type, 'Content-Security-Policy': csp, 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' };
    builder.addExchange(origin + (name === '/index.html' ? '/' : name), 200, headers, data);
    inventory.push({ path: name, bytes: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') });
  }
}
walk('app');
const signed = await SignedWebBundle.fromWebBundle(builder.createBundle(), [new NodeCryptoSigningStrategy(key)]);
const bundle = signed.getSignedWebBundleBytes();
fs.writeFileSync('build/siros-mini-wallet.swbn', bundle);
fs.writeFileSync('build/identity.json', JSON.stringify({ origin, version: '0.1.0', sha256: crypto.createHash('sha256').update(bundle).digest('hex'), bytes: bundle.length, assets: inventory }, null, 2));
console.log(JSON.stringify({ origin, bytes: bundle.length, bundle: 'build/siros-mini-wallet.swbn' }, null, 2));
