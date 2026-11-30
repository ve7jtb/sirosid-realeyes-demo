import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('./signed-fetch.js', import.meta.url), 'utf8').replace('export async function', 'async function');
function harness(code, serverError) {
  const stored = new Map(); let prompts = 0, connections = 0, sent;
  class Socket {
    constructor(host, port) {
      assert.equal(host, '127.0.0.1'); assert.equal(port,4319); connections++;
      this.closed = Promise.resolve();
      this.opened = Promise.resolve({
        writable: new WritableStream({write(data) { sent = JSON.parse(new TextDecoder().decode(data)); }}),
        readable: new ReadableStream({start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify(serverError ? {error:serverError} : {status:200,headers:{},body:[111,107]})+'\n')); }})
      });
    }
    async close() {}
  }
  const fetch = vm.runInNewContext(source+'; localFetch;', {Response,Headers,TextEncoder,TextDecoder,Uint8Array,TCPSocket:Socket,setTimeout,clearTimeout,fetch:()=>Promise.resolve('native'),window:{prompt(){prompts++;return code;}},sessionStorage:{getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)}});
  return {fetch,stored,stats:()=>({prompts,connections,sent})};
}

test('pairs locally once per session and sends expected API request', async()=>{
 const h=harness('a'.repeat(64));
 assert.equal(await (await h.fetch('/api/issuer/nonce')).text(),'ok');
 await h.fetch('/api/issuer/nonce');
 assert.equal(h.stats().prompts,1); assert.equal(h.stats().sent.token,'a'.repeat(64));
 assert.equal(await h.fetch('/circuits/file'),'native');
});
test('cancelled or malformed pairing never opens socket',async()=>{
 for(const code of [null,'bad']) {const h=harness(code); await assert.rejects(h.fetch('/api/issuer/nonce')); assert.equal(h.stats().connections,0);}
});
test('rejected pairing clears saved token',async()=>{
 const h=harness('b'.repeat(64),'Invalid relay token'); await assert.rejects(h.fetch('/api/issuer/nonce'),/Invalid relay token/); assert.equal(h.stored.size,0);
});
