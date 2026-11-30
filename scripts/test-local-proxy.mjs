// Run while `npm run local` is serving. Reads public metadata only.
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const origin = 'isolated-app://o75zfqwrliawaqyypav6pcfmpdofww6aa5gwb3wcxfpuvzyi7dzqaaac';
const source = await (await fetch('http://127.0.0.1:4318/client.js')).text();
const token = /token: "([a-f0-9]+)"/.exec(source)?.[1];
assert(token, 'Relay token missing from local client');

function request(message, requestOrigin = origin) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:4318/relay', { origin: requestOrigin });
    const timer = setTimeout(() => { socket.terminate(); reject(Error('Timeout')); }, 20000);
    socket.on('open', () => socket.send(JSON.stringify(message)));
    socket.on('message', data => { clearTimeout(timer); socket.close(); resolve(JSON.parse(data)); });
    socket.on('error', error => { clearTimeout(timer); reject(error); });
  });
}

const base = { token, method: 'GET', headers: {}, path: '/api/issuer/.well-known/openid-credential-issuer' };
await assert.rejects(request(base, 'https://foreign.example'), /403/);
assert.match((await request({ ...base, token: 'incorrect' })).error, /token/);
assert.match((await request({ ...base, path: 'https://foreign.example/api/mint' })).error, /route/);
assert.match((await request({ ...base, path: '/api/admin' })).error, /route/);
assert.match((await request({ ...base, method: 'DELETE' })).error, /route/);
assert.match((await request({ ...base, method: 'POST', body: [256] })).error, /body/);
const result = await request(base);
assert.equal(result.status, 200);
assert(JSON.parse(Buffer.from(result.body).toString()).credential_issuer);
console.log('PASS: foreign origin, invalid token, foreign destination, unknown route, method and body restrictions; live issuer metadata relay');
