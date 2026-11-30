import test from 'node:test';
import assert from 'node:assert/strict';
import { offerHandoff, proofHandoff, oncePerUri, ISSUER_ORIGIN, VERIFIER_ORIGIN } from './handoff-policy.mjs';

const offer = ISSUER_ORIGIN + '/credential-offer/test-offer';
const request = new URL('openid4vp://cb');
request.searchParams.set('client_id', 'x509_san_dns:sirosid-realeyes-siros-verifier.fly.dev');
request.searchParams.set('request_uri', VERIFIER_ORIGIN + '/vp/request/test-request');
request.searchParams.set('request_uri_method', 'get');

test('accepts exact issuer offer in raw and wrapped forms', () => {
  assert.equal(offerHandoff(offerHandoff(offer)), offerHandoff(offer));
});
test('rejects foreign or ambiguous offer destinations', () => {
  for (const bad of [offer.replace('.fly.dev', '.fly.dev.evil.test'), offer + '?redirect=evil', offer + '#fragment', offer.replace('https:', 'http:'), ISSUER_ORIGIN + '/admin', offer.replace('https://', 'https://user:pass@'), 'openid-credential-offer://?credential_offer={}', offerHandoff(offer) + '&credential_offer_uri=other']) {
    assert.throws(() => offerHandoff(bad));
  }
});
test('accepts only the expected verifier request URI and client', () => {
  assert.equal(proofHandoff(request.href), request.href);
  for (const [key, value] of [['client_id','https://evil.test'], ['request_uri','https://evil.test/vp/request/test'], ['request_uri',VERIFIER_ORIGIN + '/admin'], ['request_uri_method','post'], ['response_uri','https://evil.test']]) {
    const bad = new URL(request); bad.searchParams.set(key,value);
    assert.throws(() => proofHandoff(bad.href));
  }
  assert.throws(() => proofHandoff(request.href + '&client_id=other'));
});
test('concurrent observations submit once and never retry ambiguous failure', async () => {
  let calls = 0, finish;
  const submit = oncePerUri(async () => { calls++; await new Promise(resolve => finish = resolve); });
  const pending = submit('one');
  assert.equal(await submit('one'), false);
  finish(); assert.equal(await pending, true); assert.equal(calls, 1);
  const failing = oncePerUri(async () => { throw Error('connection lost after submission'); });
  await assert.rejects(failing('two'));
  assert.equal(await failing('two'), false);
});
