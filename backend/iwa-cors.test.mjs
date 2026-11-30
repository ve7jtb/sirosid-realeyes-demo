import test from 'node:test';
import assert from 'node:assert/strict';
import { handleIwaCors, IWA_ORIGIN } from './iwa-cors.mjs';

function run({ origin = IWA_ORIGIN, method = 'GET', url = '/api/issuer/.well-known/openid-credential-issuer', headers = {}, initial = {} } = {}) {
  const output = new Map(Object.entries(initial).map(([k, v]) => [k.toLowerCase(), v]));
  const res = { statusCode: 200, ended: false,
    getHeader: k => output.get(k.toLowerCase()),
    setHeader: (k, v) => output.set(k.toLowerCase(), v),
    end() { this.ended = true; }
  };
  const req = { url, method, headers: { ...(origin === null ? {} : { origin }), ...headers } };
  return { handled: handleIwaCors(req, res), res, output };
}

test('allows exactly the installed IWA on wallet API responses, including downstream errors', () => {
  for (const url of ['/api/issuer/token', '/api/verifier/response', '/api/mint', '/api/verify/start', '/api/verify/session/abc/status', '/api/verify/session/abc/complete']) {
    const { handled, res } = run({ url, method: 'POST' });
    assert.equal(handled, false);
    assert.equal(res.getHeader('Access-Control-Allow-Origin'), IWA_ORIGIN);
    assert.equal(res.getHeader('Access-Control-Allow-Credentials'), undefined);
    assert.match(res.getHeader('Access-Control-Expose-Headers'), /DPoP-Nonce/);
    res.statusCode = 401;
    assert.equal(res.getHeader('Access-Control-Allow-Origin'), IWA_ORIGIN);
  }
});

test('preflight is handled locally and allows bearer/DPoP protocol headers', () => {
  const { handled, res } = run({ method: 'OPTIONS', headers: {
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'Content-Type, Authorization, DPoP'
  } });
  assert.equal(handled, true);
  assert.equal(res.ended, true);
  assert.equal(res.statusCode, 204);
  assert.equal(res.getHeader('Access-Control-Allow-Origin'), IWA_ORIGIN);
  assert.match(res.getHeader('Vary'), /Access-Control-Request-Headers/);
});

test('does not grant access to foreign, null, or deceptively suffixed origins', () => {
  for (const origin of [null, 'null', 'https://evil.example', IWA_ORIGIN + '.evil.example', IWA_ORIGIN + '/']) {
    const { handled, res } = run({ origin });
    assert.equal(handled, false);
    assert.equal(res.getHeader('Access-Control-Allow-Origin'), undefined);
    assert.equal(res.getHeader('Vary'), 'Origin');
  }
});

test('does not extend CORS to unrelated paths', () => {
  for (const url of ['/', '/api/issuer-evil/token', '/api/mint/other', '/api/admin', '/api/verify/session/abc/delete']) {
    const { output } = run({ url });
    assert.equal(output.size, 0);
  }
});

test('rejects unsupported preflight methods and headers without granting CORS', () => {
  for (const headers of [
    { 'access-control-request-method': 'DELETE' },
    { 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-unapproved' }
  ]) {
    const { handled, res } = run({ method: 'OPTIONS', headers });
    assert.equal(handled, true);
    assert.equal(res.statusCode, 403);
    assert.equal(res.getHeader('Access-Control-Allow-Origin'), undefined);
  }
});

test('merges Vary without replacing cache dimensions or duplicating Origin', () => {
  const { res } = run({ initial: { Vary: 'Accept-Encoding, origin' } });
  assert.equal(res.getHeader('Vary'), 'Accept-Encoding, Origin');
  assert.equal(run({ initial: { Vary: '*' } }).res.getHeader('Vary'), '*');
});
