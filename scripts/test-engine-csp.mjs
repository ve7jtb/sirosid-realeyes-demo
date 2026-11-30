// Run with --disallow-code-generation-from-strings to reproduce IWA's
// string-compilation restriction while exercising the real WASM constructor.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import init, { WasmEngine } from '../app/engine2/engine_adapter_wasm.js';

assert.throws(() => new Function('return 1'), EvalError);
await init({ module_or_path: fs.readFileSync(new URL('../app/engine2/engine_adapter_wasm_bg.wasm', import.meta.url)) });
const engine = new WasmEngine({
  host: {
    sign: async () => { throw Error('Signing not used in session test'); },
    signingKey: async () => { throw Error('Key not used in session test'); },
    consent: async () => ({ consented: false }),
    match: async () => null,
    vp: async () => { throw Error('Presentation not used in session test'); }
  },
  fetch: async () => { throw Error('No network in this test'); },
  pdp: { evaluate: async () => ({ decision: true }) },
  kv: { get: async () => null, put: async () => {}, del: async () => {} },
  onNotification: () => {}
});
try {
  const result = await engine.request('wmp.session.create', {
    wmp: { version: '0.1', sender: 'mini-wallet' },
    capabilities_offered: { flows: { max_concurrent: 4 } },
    security: { mode: 'tls' }
  });
  assert(result?.wmp?.session_id, 'Engine must create a WMP session');
  console.log('PASS: real wallet engine constructs and opens a session with string compilation disabled');
} finally { engine.free(); }
