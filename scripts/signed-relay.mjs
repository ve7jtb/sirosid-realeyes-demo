import net from 'node:net';
import crypto from 'node:crypto';
import { relayToken } from './signed-relay-secret.mjs';
import { isWalletApi } from '../backend/iwa-cors.mjs';
const secret = Buffer.from(relayToken());
const upstream = 'https://sirosid-realeyes-mini-wallet.fly.dev';
const limit = 64 * 1024 * 1024;
const server = net.createServer(socket => {
  let input = Buffer.alloc(0), consumed = false;
  const controller = new AbortController();
  socket.setTimeout(130000, () => socket.destroy());
  socket.on('error', () => {});
  socket.on('close', () => controller.abort());
  socket.on('data', async chunk => {
    if (consumed) return;
    if (input.length + chunk.length > limit) { socket.destroy(); return; }
    input = Buffer.concat([input, chunk]);
    const end = input.indexOf(10);
    if (end < 0) return;
    consumed = true;
    try {
      const message = JSON.parse(input.subarray(0, end).toString()); input = null;
      const supplied = Buffer.from(typeof message.token === 'string' ? message.token : '');
      if (supplied.length !== secret.length || !crypto.timingSafeEqual(supplied, secret)) throw Error('Invalid relay token');
      if (typeof message.path !== 'string' || !message.path.startsWith('/api/')) throw Error('Unapproved API route');
      const target = new URL(message.path, upstream);
      if (target.origin !== upstream || target.username || target.password || !isWalletApi(target.pathname) || !['GET','HEAD','POST'].includes(message.method)) throw Error('Unapproved API route');
      if (message.body != null && (!Array.isArray(message.body) || message.body.length > 16 * 1024 * 1024 || message.body.some(b => !Number.isInteger(b) || b < 0 || b > 255))) throw Error('Invalid request body');
      const headers = new Headers();
      for (const name of ['accept','content-type','authorization','dpop']) if (message.headers?.[name]) headers.set(name, message.headers[name]);
      const response = await fetch(target, { method: message.method, headers, redirect: 'manual', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]), body: ['GET','HEAD'].includes(message.method) || message.body == null ? undefined : new Uint8Array(message.body) });
      if (response.status >= 300 && response.status < 400) throw Error('Unexpected upstream redirect');
      const chunks = []; let size = 0;
      for await (const chunk of response.body || []) {
        size += chunk.length;
        if (size > 16 * 1024 * 1024) { controller.abort(); throw Error('Response too large'); }
        chunks.push(chunk);
      }
      const responseHeaders = {};
      for (const name of ['content-type','dpop-nonce','www-authenticate','location']) if (response.headers.has(name)) responseHeaders[name] = response.headers.get(name);
      socket.end(JSON.stringify({ status: response.status, headers: responseHeaders, body: Array.from(Buffer.concat(chunks)) }) + '\n');
      console.log(`Signed relay ${message.method} -> ${response.status}`);
    } catch (error) {
      // Never include upstream values, URLs, credentials or tokens in errors.
      const safe = ['Invalid relay token','Unapproved API route','Invalid request body','Unexpected upstream redirect','Response too large'];
      socket.end(JSON.stringify({ error: safe.includes(error.message) ? error.message : 'Relay request failed' }) + '\n');
    }
  });
});
server.maxConnections = 16;
server.listen(4319, '127.0.0.1', () => console.log('Signed IWA relay listening on 127.0.0.1:4319'));
