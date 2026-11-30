import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isWalletApi } from '../backend/iwa-cors.mjs';
import { WebSocketServer } from 'ws';

const root = fileURLToPath(new URL('../app/', import.meta.url));
const upstream = 'https://sirosid-realeyes-mini-wallet.fly.dev';
const port = 4318;
const automaticHandoff = process.env.IWA_AUTOMATIC_HANDOFF === '1';
const token = crypto.randomBytes(32).toString('hex');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.zst': 'application/octet-stream' };
const iwaOrigin = 'isolated-app://o75zfqwrliawaqyypav6pcfmpdofww6aa5gwb3wcxfpuvzyi7dzqaaac';
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:4318; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-src https://sirosid-realeyes-demo-web.fly.dev https://sirosid-realeyes-siros-verifier.fly.dev; require-trusted-types-for 'script'";
const fetchShim = `
const localFetch = async (resource, options = {}) => {
  if (typeof resource === 'string' && resource.startsWith('/api/')) {
    const bytes = options.body == null ? null : Array.from(new Uint8Array(await new Response(options.body).arrayBuffer()));
    return new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:4318/relay');
      const timer = setTimeout(() => { socket.close(); reject(new Error('Local relay timed out')); }, 125000);
      let done = false;
      const finish = () => { done = true; clearTimeout(timer); socket.close(); };
      socket.onopen = () => socket.send(JSON.stringify({ token: ${JSON.stringify(token)}, path: resource, method: options.method || 'GET', headers: Object.fromEntries(new Headers(options.headers)), body: bytes }));
      socket.onmessage = event => {
        try {
          const answer = JSON.parse(event.data);
          if (answer.error) throw new Error(answer.error);
          const response = new Response([204,205,304].includes(answer.status) ? null : new Uint8Array(answer.body), { status: answer.status, headers: answer.headers });
          finish(); resolve(response);
        } catch (error) { finish(); reject(error); }
      };
      socket.onerror = () => { finish(); reject(new Error('Local relay connection failed')); };
      socket.onclose = () => { if (!done) { clearTimeout(timer); reject(new Error('Local relay closed')); } };
    });
  }
  return fetch(resource, options);
};\n`;

export const server = http.createServer(async (req, res) => {
  try {
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) {
      console.log('Refused host:', req.headers.host);
      res.writeHead(403).end('Invalid host'); return;
    }
    if (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['x-local-wallet-token'] !== token) {
      console.log('Refused cross-site request; token present:', Boolean(req.headers['x-local-wallet-token']));
      res.writeHead(403).end('Cross-site requests refused'); return;
    }
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    res.setHeader('Cache-Control', 'no-store');
    if (url.pathname.startsWith('/api/')) {
      res.writeHead(404).end('Use the authenticated WebSocket relay'); return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const filename = path.resolve(root, '.' + pathname);
    if (!filename.startsWith(root) || pathname.includes('\\')) { res.writeHead(403).end(); return; }
    const bridgeFiles = ['/embedded-flows.js', '/controlled-flows.js', '/handoff-policy.mjs'];
    let data = await fs.readFile(bridgeFiles.includes(pathname) ? new URL('.' + pathname, import.meta.url) : filename);
    if (pathname === '/client.js') {
      let source = data.toString().replace('const API_BASE = "https://sirosid-realeyes-mini-wallet.fly.dev";', 'const API_BASE = "";');
      // Keep genuine face-check credentials separate from synthetic demos.
      source = source.replace('new LocalStorageWalletStorage("realeyes-example")', 'new LocalStorageWalletStorage("realeyes-embedded-face-check")');
      if (automaticHandoff) source = source.replace('new LocalStorageWalletStorage("realeyes-embedded-face-check")', 'new LocalStorageWalletStorage(sessionStorage.getItem("siros-active-wallet") || "realeyes-embedded-face-check")');
      source = source.replace(/\bfetch\(/g, 'localFetch(');
      source += '\nexport { routeUri, receiveLeg, presentScanned };\n';
      data = Buffer.from(fetchShim + source);
    } else if (pathname === '/diagnostics.js') {
      let source = data.toString().replace(upstream + '/api/', '/api/').replace(/\bfetch\(/g, 'localFetch(');
      data = Buffer.from(fetchShim + source);
    } else if (pathname === '/.well-known/manifest.webmanifest') {
      const manifest = JSON.parse(data);
      manifest.name = 'SIROS Mini-wallet Local Test'; manifest.short_name = 'SIROS Local';
      manifest.version = '0.1.1';
      if (automaticHandoff) {
        manifest.version = '0.1.2';
        manifest.permissions_policy['controlled-frame'] = ['self'];
      }
      manifest.permissions_policy.camera = ['self', 'https://sirosid-realeyes-demo-web.fly.dev'];
      manifest.permissions_policy['clipboard-write'] = ['self', 'https://sirosid-realeyes-demo-web.fly.dev', 'https://sirosid-realeyes-siros-verifier.fly.dev'];
      data = Buffer.from(JSON.stringify(manifest));
    } else if (pathname === '/index.html') {
      const flowScript = automaticHandoff ? 'controlled-flows.js' : 'embedded-flows.js';
      data = Buffer.from(data.toString().replace('IWA demo ·', 'Real face-check wallet ·') + `\n<script type="module" src="/${flowScript}"></script>\n`);
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(filename)] ?? 'application/octet-stream',
      'Content-Security-Policy': csp,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin'
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    res.statusCode = error.code === 'ENOENT' ? 404 : 502;
    res.end(error.code === 'ENOENT' ? 'Not found' : 'Local proxy request failed');
    console.error('Request failed:', error.code ?? error.name);
  }
});
server.listen(port, '127.0.0.1', () => console.log(`IWA Dev Mode Proxy: http://127.0.0.1:${port}`));

const sockets = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/relay' || req.headers.host !== `127.0.0.1:${port}` || req.headers.origin !== iwaOrigin) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
  }
  sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws));
});
sockets.on('connection', socket => {
  // One request per connection keeps cancellation and responses unambiguous.
  socket.once('message', async data => {
    try {
      const message = JSON.parse(data.toString());
      if (message.token !== token) throw Error('Invalid local relay token');
      const target = new URL(message.path, upstream);
      if (target.origin !== upstream || !isWalletApi(target.pathname) || !['GET', 'HEAD', 'POST'].includes(message.method)) throw Error('Unapproved API route');
      const headers = new Headers();
      for (const name of ['accept', 'content-type', 'authorization', 'dpop']) {
        if (message.headers?.[name]) headers.set(name, message.headers[name]);
      }
      if (message.body != null && (!Array.isArray(message.body) || message.body.length > 16 * 1024 * 1024 || message.body.some(b => !Number.isInteger(b) || b < 0 || b > 255))) throw Error('Invalid request body');
      const response = await fetch(target, {
        method: message.method, headers, redirect: 'manual',
        body: ['GET', 'HEAD'].includes(message.method) ? undefined : message.body == null ? undefined : new Uint8Array(message.body),
        signal: AbortSignal.timeout(120000)
      });
      if (response.status >= 300 && response.status < 400) throw Error('Unexpected upstream redirect');
      const responseHeaders = {};
      for (const name of ['content-type', 'dpop-nonce', 'www-authenticate', 'location']) {
        if (response.headers.has(name)) responseHeaders[name] = response.headers.get(name);
      }
      socket.send(JSON.stringify({ status: response.status, headers: responseHeaders, body: Array.from(new Uint8Array(await response.arrayBuffer())) }));
      const logPath = target.pathname.replace(/\/session\/[^/]+/, '/session/[id]')
        .replace(/\/credential-offer\/[^/]+/, '/credential-offer/[id]')
        .replace(/\/vp\/(request|response)\/[^/]+/, '/vp/$1/[id]');
      console.log(`${message.method} ${logPath} -> ${response.status}`);
    } catch (error) {
      socket.send(JSON.stringify({ error: error.message || 'Local relay failed' }));
    }
  });
});
