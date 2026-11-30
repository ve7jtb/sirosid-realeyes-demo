import test from 'node:test';
import assert from 'node:assert/strict';
import { protocolRequest } from './handoff-policy.mjs';
import { activeWalletNamespace } from './wallet-namespace.mjs';
import { memoryStore } from '../app/lib/storage.js';
const params = new URLSearchParams({client_id:'x509_san_dns:sirosid-realeyes-siros-verifier.fly.dev', request_uri:'https://sirosid-realeyes-siros-verifier.fly.dev/vp/request/test',request_uri_method:'get'});
test('HAIP and dedicated launch scheme preserve exact OpenID4VP parameters',()=>{
 for(const scheme of ['haip','web+siroswallet']) assert.equal(protocolRequest(`${scheme}://cb?${params}`),`openid4vp://cb?${params}`);
});
test('rejects unexpected origin, duplicate parameters and wrong schemes',()=>{
 for(const value of [`openid4vp://cb?${params}`,`haip://other?${params}`,`haip://cb?${params}&client_id=bad`,`haip://cb?${params.toString().replace('sirosid-realeyes-siros-verifier.fly.dev%2F','evil.test%2F')}`]) assert.throws(()=>protocolRequest(value));
});
test('new window recovers latest legacy credential namespace without moving records',()=>{
 const local=memoryStore(),session=memoryStore();
 const old='realeyes-auto-11111111-1111-1111-1111-111111111111';
 const fresh='realeyes-auto-22222222-2222-2222-2222-222222222222';
 local.setItem(old+':credential:a',JSON.stringify({received_at_unix:1}));
 local.setItem(fresh+':credential:b',JSON.stringify({received_at_unix:2}));
 assert.equal(activeWalletNamespace(local,session),fresh);
 assert.equal(activeWalletNamespace(local,memoryStore()),fresh);
 assert(local.getItem(old+':credential:a')); assert(local.getItem(fresh+':credential:b'));
});
test('explicit current namespace wins even when it is empty',()=>{
 const local=memoryStore(),session=memoryStore();
 session.setItem('siros-active-wallet','realeyes-auto-33333333-3333-3333-3333-333333333333');
 assert.equal(activeWalletNamespace(local,session),session.getItem('siros-active-wallet'));
});
