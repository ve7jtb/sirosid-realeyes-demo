# Open the signed IWA from a separate verifier

## Verified result

On 2026-11-30, signed bundle **0.2.4** installed in Chrome 158 on macOS successfully handled a `haip://` request from the separate SIROS verifier tab. Chrome displayed **Open SIROS Mini-wallet IWA?** and its first-use protocol-handler permission. The wallet recovered its existing face-check credential, displayed the received request confirmation, and submitted the proof. The separate verifier reached `/vp/complete` with **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust.

No camera or copy/paste of a presentation request was used. The wallet still uses the local relay. Because this test started a new app session, the relay pairing code was entered once; backend CORS migration would remove that separate pairing requirement. No request handles or pseudonyms are recorded here.

## Use the existing hosted verifier without backend changes

1. Install [signed release 0.2.4](https://github.com/ve7jtb/sirosid-realeyes-demo/releases/tag/v0.2.4), verify its SHA-256 checksum, and run/pair your local relay using the [README setup instructions](../README.md#download-and-test). Version 0.2.3 does not register these protocols. Building from a fresh checkout creates a different signing identity.
2. Open `https://sirosid-realeyes-siros-verifier.fly.dev/` in a separate Chrome tab.
3. Select **Pseudonym + over 18 (zero-knowledge)**.
4. Change **Wallet URI scheme** to **haip**.
5. Click **Direct link**, then **Open the presentation request in your wallet**.
6. Allow Chrome to open **SIROS Mini-wallet IWA** and to handle HAIP links when prompted. The test did not enable “Always allow” or “Remember this choice.”
7. In the IWA, click **Present to SIROS verifier**. The result appears in the original Chrome tab.

Start from a fresh verifier page when generating a new test request. Reusing a page with an outstanding request produced an upstream “superseded by a new request” result during testing; reloading before creating the new request resolved it.

## Why HAIP rather than openid4vp?

Chromium's IWA-specific custom-handler validation accepts nonempty ASCII-letter components separated by hyphens, plus the ordinary `web+` custom scheme form. Its current implementation rejects `openid4vp` because of the digit `4`. The existing verifier already supports the letter-only `haip` scheme.

References: [Chromium protocol-handler validation](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/common/custom_handlers/protocol_handler_utils.cc), [Chrome protocol-handler manifest documentation](https://developer.chrome.com/docs/web-platform/best-practices/url-protocol-handler).

The signed manifest adds:

```json
{
  "protocol_handlers": [
    { "protocol": "haip", "url": "/?request=%s" },
    { "protocol": "web+siroswallet", "url": "/?request=%s" }
  ],
  "launch_handler": { "client_mode": "navigate-existing" }
}
```

The IWA validates the launch URI's shape, exact SIROS client ID, HTTPS request URI origin/path, method and allowed parameters. It converts only the transport scheme to `openid4vp:` for the existing wallet engine; the signed request and query parameters are unchanged. The engine performs its existing request processing. HAIP here is a supported invocation scheme, not a claim that this prototype meets every HAIP profile requirement.

Requests are not submitted merely because an external link launches the app. The wallet shows a confirmation and removes the request handle from its visible URL/history entry. Foreign or malformed requests are rejected. Existing wallet data is not moved or deleted: a persistent namespace pointer lets a new window find the credential; for older builds without that pointer it selects the most recently received credential namespace.

## Add the exact “Open in SIROS Mini-wallet” label

We cannot edit the hosted verifier deployment. Its existing generic link already works with **haip** as described above. SIROS can change its label while keeping the HAIP request URL:

```js
const link = document.createElement('a');
link.textContent = 'Open in SIROS Mini-wallet';
link.href = payload.authorization_request; // created with the haip scheme
container.append(link);
```

For an app-specific link that avoids competing HAIP handlers, the verifier can keep its ordinary `openid4vp://cb?...` authorization request and create this additional link:

```js
const uri = payload.authorization_request;
if (!uri.startsWith('openid4vp://cb?')) throw new Error('Unexpected request URI');
const link = document.createElement('a');
link.textContent = 'Open in SIROS Mini-wallet';
link.href = 'web+siroswallet:' + uri.slice('openid4vp:'.length);
container.append(link);
```

The dedicated scheme is registered and its parser is unit-tested. The live end-to-end test used the hosted verifier's HAIP link; the dedicated-scheme variant has not had a separate browser end-to-end test. The link must be activated by a user gesture. Chrome may display an app-selection or permission prompt, especially if another wallet also handles HAIP.

## Validation

`node --test scripts/protocol-handoff.test.mjs scripts/handoff-policy.test.mjs scripts/signed-fetch.test.mjs backend/iwa-cors.test.mjs` passes 17 tests, including request validation, duplicate-parameter rejection, namespace recovery, pairing and CORS. The real WASM engine CSP check also passes. No browser flags or backend changes were needed for this test beyond the previously enabled IWA development installation support.
