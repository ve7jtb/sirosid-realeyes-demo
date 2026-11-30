import net from 'node:net';
import assert from 'node:assert/strict';
import { relayToken } from './signed-relay-secret.mjs';
const token = relayToken();
function request(message, fragmented = false) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(4319, '127.0.0.1');
    socket.setTimeout(20000, () => socket.destroy(Error('Timeout')));
    let reply = '';
    socket.on('error', reject);
    socket.on('data', chunk => reply += chunk);
    socket.on('end', () => { try { resolve(JSON.parse(reply)); } catch(e) { reject(e); } });
    socket.on('connect', () => {
      const wire = JSON.stringify(message) + '\n';
      if (fragmented) { socket.write(wire.slice(0, 7)); setTimeout(() => socket.write(wire.slice(7)), 10); }
      else socket.write(wire);
    });
  });
}
const base = { token, path: '/api/issuer/.well-known/openid-credential-issuer', method: 'GET' };
for (const change of [{token:'wrong'}, {path:'https://evil.test/api/issuer'}, {path:'/api/admin'}, {method:'DELETE'}, {body:[256]}]) assert((await request({...base,...change})).error);
const answer = await request(base, true);
assert.equal(answer.status,200);
assert(JSON.parse(Buffer.from(answer.body)).credential_issuer);
console.log('PASS: signed relay rejects invalid authentication, destinations, methods and bodies; fragmented request returns live issuer metadata');
