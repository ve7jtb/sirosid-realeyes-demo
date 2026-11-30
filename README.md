# SIROS mini-wallet IWA prototype

Packaged from the public assets served by https://sirosid-realeyes-mini-wallet.fly.dev/ on 2026-11-30. The linked source repository was unavailable through the GitHub connection. `upstream/` preserves the downloaded modules; `scripts/build.mjs` applies the IWA adaptations into `app/`.

**For the SIROS team:** start with the [handoff guide](docs/siros-handoff-guide.md) for installation, tested flows, and backend changes needed to remove the relay.

## Download and test

Download the signed `.swbn` and SHA-256 checksum from [GitHub Releases](https://github.com/ve7jtb/sirosid-realeyes-demo/releases). Public version **[0.2.4](https://github.com/ve7jtb/sirosid-realeyes-demo/releases/tag/v0.2.4)** contains no relay pairing secret; each tester pairs it with their own local relay.

1. Clone this repository, use Node 24+, and run `npm ci`.
2. Run `npm run signed-relay` and keep that terminal running. It listens only on `127.0.0.1:4319` and creates a local secret in ignored `private/signed-relay-token`.
3. Install the downloaded bundle through Chrome's `chrome://iwa-dev/` (IWA and IWA developer-mode support must be enabled). For Chrome 150 on ChromeOS, use the 0.2.5 compatibility bundle and `chrome://web-app-internals/` as described below. Allow the app's requested device-services access for the local relay.
4. In another terminal in the checkout, run `cat private/signed-relay-token`. Enter that code into the IWA's pairing prompt when **Check installation** or the first credential request connects to the relay. Treat it as a local secret; do not post it to GitHub. It is kept in the app's session storage and may need re-entry after closing the app.
5. Run **Check installation**, then **Face check and prove over 18**. Complete the camera step; import and proof follow automatically. The external-wallet Save action is still incomplete and does not encrypt credentials.

The public **0.2.3** release passed a fresh end-to-end test in Chrome 158 on macOS on 2026-11-30. The actual GitHub download was checksum-verified and installed; runtime relay pairing and all installation checks passed, including a reload without another pairing prompt. After a fresh real face check, the credential imported and the over-18 proof submitted automatically. The embedded verifier displayed **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust. No offer/request copy-and-paste was used. Automated pairing, handoff and CORS tests also pass. The private signing key remains with the maintainer; building from a fresh checkout generates a different app identity. Download the release to use the documented signed origin.

## QR presentation to a separate verifier — verified in 0.2.3

On 2026-11-30, the signed 0.2.3 IWA successfully presented its stored face-check credential to the SIROS verifier opened in a **separate Chrome tab**, using a QR request:

1. Opened `https://sirosid-realeyes-siros-verifier.fly.dev/` in Chrome and selected **Pseudonym + over 18 (zero-knowledge)**, then **QR code**.
2. Opened **Scan a QR code → Start camera** in the signed IWA. The user scanned the verifier's QR.
3. The IWA reported **the proof submitted — the verdict shows on the demo screen**.
4. The separate Chrome verifier reached `/vp/complete` and displayed **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust.

This confirms camera-QR presentation to an external verifier page, independently of the embedded automatic handoff. The test used the existing local relay and the SIROS verifier's unmodified age preset; it does not establish support for arbitrary verifier origins. The age-cutoff limitation documented below still applies. No request tokens, personal claim values, or pseudonyms are recorded here.

## Camera-free launch links — signed release 0.2.4

A separate Chrome verifier can now launch the signed IWA with its presentation request. The **haip → Direct link** path passed end to end with **Credential verified** and **ageOver: true**. See [protocol-handler setup, test results, and the “Open in SIROS Mini-wallet” integration snippet](docs/protocol-handler-handoff.md). Download [signed release 0.2.4](https://github.com/ve7jtb/sirosid-realeyes-demo/releases/tag/v0.2.4) for protocol handling. This release was tested with an existing face-check credential; the fresh face-check/import validation above was performed in 0.2.3.

On 2026-11-30, a follow-up test downloaded the public 0.2.4 bundle from GitHub and verified it against `SHA256SUMS`. It matched the previously installed/tested bundle. Chrome declined reinstalling the same version (“Installed app is already on version 0.2.4”), so the test continued with that existing installation and its stored face-check credential.

From a fresh separate Chrome verifier page, **Pseudonym + over 18 (zero-knowledge) → haip → Direct link** opened the signed IWA. Clicking **Present to SIROS verifier** submitted the proof, and the original Chrome tab reached `/vp/complete` with **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust. No camera, presentation-request copy/paste, or new pairing prompt was needed in this session. The authenticated local relay remained required; a new app session may still require pairing. This was a presentation retest, not a fresh face-check or clean-install test. The dedicated `web+siroswallet` variant remains parser-tested only.

## Chromebook validation — signed 0.2.5 (Chrome 150)

On **2026-11-30**, the [0.2.5 Chrome 150 compatibility prerelease](https://github.com/ve7jtb/sirosid-realeyes-demo/releases/tag/v0.2.5-chrome150-test) passed end to end on a Chromebook running **Chrome 150.0.7871.289 LTS**:

- Updated the signed IWA through `chrome://web-app-internals/`, retaining its signing identity.
- Ran the authenticated local relay in the Chromebook's Linux environment at `127.0.0.1:4319`, paired the wallet, and allowed the requested device-services access. All installation diagnostics passed, including issuer metadata through the relay.
- Completed a real Realeyes face check inside the IWA. The credential imported automatically and the embedded over-18 proof succeeded.
- From a fresh **separate Chrome verifier**, selected **Pseudonym + over 18 (zero-knowledge) → haip → Direct link**. The link opened the IWA; **Present to SIROS verifier** submitted the stored credential's proof without a camera or presentation-request copy/paste.
- Both the embedded and separate verifier displayed **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust. The separate tab reached `/vp/complete`.

The compatibility bundle uses Chrome 150's legacy `direct-sockets-private` permission instead of the newer `loopback-network` policy used by 0.2.4. It remains a prerelease for this older Chrome version, not a replacement for the Chrome 158/macOS build. Linux-to-ChromeOS relay connectivity is confirmed on this tested Chromebook; other devices and administrator policies may differ. Keep Linux and the relay running. See the [ChromeOS installation steps and relay caveats](docs/siros-handoff-guide.md#chromeos-installation--verified-on-chrome-150).

## Current status and backend handoff

The public signed **0.2.3** IWA has passed the real face check, automatic credential import, and automatic over-18 proof in Chrome, using the Mac relay. For the exact server changes and client migration needed to remove that relay, see **[Backend CORS changes for the signed IWA](docs/backend-cors-for-signed-iwa.md)**, with ready-to-integrate middleware in [backend/iwa-cors.mjs](backend/iwa-cors.mjs). No remote backend change has been deployed.

The sections below record the successive prototype versions and their results.

## Initial 0.1.0 installation and tests

Installed version **0.1.0** in stock **Google Chrome 158.0.8127.37 on macOS**, using `chrome://iwa-dev/` after the user enabled the IWA and IWA developer-mode flags and relaunched Chrome.

Bundle: `build/siros-mini-wallet.swbn` (6,005,310 bytes).

Origin: `isolated-app://x6dzmwbb2ywnoq65m25obtu34mxyuk56434hqy5h5yeimjrxgoxqaaic`

Observed in the installed application's diagnostic page:

- Secure context and cross-origin isolation: true.
- Local storage read/write: pass (temporary probe removed).
- Wallet engine WASM initialization: pass.
- ZK prover WASM initialization: pass.
- Longfellow circuit pin validation and decompression: pass.
- Bundled jsQR module loading: pass.
- Issuer metadata fetch: **failed**, consistent with the remote API's missing CORS response headers.
- Wallet home, scan/paste dialog, and empty-wallet refusal of a verification request: pass.

Camera capture, credential issuance, actual proof generation/submission, and passkey adoption have not been tested. No real credential was imported or biometric check performed.

## Remaining server integration

The original site proxies issuer/verifier calls through same-origin `/api/` endpoints. An installed bundle cannot run that server. This prototype explicitly targets the existing HTTPS mini-wallet backend. It currently omits `Access-Control-Allow-Origin`, so Chrome blocks responses to the IWA.

The backend needs an explicit allowlist for the origin above, `Vary: Origin`, and appropriate OPTIONS handling for the methods and headers actually used. Apply it to `/api/issuer`, `/api/verifier`, `/api/mint`, and `/api/verify` as needed. Review authentication/session handling before enabling those endpoints; adding CORS is not authentication. No production server was modified.

The upstream wallet also uses a demo trust plugin, automatically consents to presentations, and stores credentials in unencrypted localStorage. IWA packaging does not change those properties. Its Save action opens a separate wallet frontend; the upstream comments state credential migration is not implemented yet.

## Build

Use Node 24 or later and the pinned npm dependencies:

```sh
npm install
npm run build
```

For the initial build, existing local copies of `wbn@0.0.10` and `wbn-sign@0.3.3` were reused. Subsequent npm installation generated `package-lock.json`; use Node 24 for signing builds.

The Ed25519 signing key is generated once in ignored `private/iwa-key.pem` with mode 0600. Keep that key to preserve the app identity; do not publish it. Package identity, asset hashes, and bundle SHA-256 are recorded in `build/identity.json`.

`python3 scripts/fetch-assets.py` refreshes the public upstream snapshot (network required). This deliberately changes the captured version, so review changes before rebuilding. jsQR is pinned to 1.4.0 and bundled rather than imported remotely. The build retains the downloaded attribution comments.

Install the bundle through Chrome's IWA developer tool. Launch **SIROS Mini-wallet IWA**, then select **Check installation** to rerun the runtime checks. The camera starts only after selecting **Start camera** in the scan dialog.

## Local proxy test (no remote backend changes)

An additional **SIROS Mini-wallet Local Test** IWA is installed through Chrome's Dev Mode Proxy at `http://127.0.0.1:4318`. It has a separate origin/storage from the signed app:

`isolated-app://o75zfqwrliawaqyypav6pcfmpdofww6aa5gwb3wcxfpuvzyi7dzqaaac`

Start the server from this project:

```sh
npm run local
```

Keep it running while using the test IWA. Reload the IWA after restarting the server, because each process generates a new in-memory relay token. Stop with Ctrl-C in its terminal. No launch agent or login service is installed.

Chrome's IWA development resource loader strips API headers and permits only GET/HEAD. Therefore the local adapter transports API method, headers and body over the explicitly supported development WebSocket connection, `ws://127.0.0.1:4318/relay`. The Node server performs the original HTTPS request against the fixed mini-wallet backend and returns the response to the wallet engine. The app's WASM performs the cryptography locally.

The relay binds only to loopback, checks the exact test IWA Origin on WebSocket upgrades, requires the per-process token, restricts API routes and methods, bounds request size, validates TLS, and rejects upstream redirects. It does not log request/response bodies, authorization headers, or credentials. API payloads do pass through the local Node process in memory. It is a development transport, not a production solution for the signed bundle.

Observed in stock Chrome: all installation checks **including issuer metadata connectivity** now pass through this relay. The relay restriction tests also pass:

```sh
node scripts/test-local-proxy.mjs
```

### Full-flow result — 2026-11-30

**Passed in stock Chrome 158.0.8127.37 on this Mac**, in the installed Local Test IWA:

1. **Scan QR → no QR at hand? mint a demo credential here** created a synthetic demo offer.
2. Token, nonce, and credential endpoints returned HTTP 200; the wallet displayed the Nym authentication credential.
3. Verification request creation and retrieval returned HTTP 200.
4. The IWA generated and submitted its proof; the verifier response, status, and completion endpoints returned HTTP 200.
5. The wallet displayed **VERIFIED — the zero-knowledge answer**, an **account recovery — the pseudonym** result, and **proof system: Longfellow**.
6. Reloading the IWA preserved the credential card.

No age predicate appeared in that result, so this run verifies the pseudonym proof, not an over-18 assertion. This used the upstream synthetic demo path, not a Realeyes face check. Camera capture, passkey adoption, repeated-presentation pseudonym stability, and the signed-bundle network flow remain untested.

The full flow exposed an engine adapter incompatibility that initialization-only checks missed: wasm-bindgen called `new Function` to construct a fixed missing-host-callback rejection function. `scripts/build.mjs` now replaces that exact helper with equivalent static JavaScript, refusing any unfamiliar function body. The patched `app/engine2/engine_adapter_wasm.js` was used for the successful local run. Chrome's CSP remains enforced; no `unsafe-eval` permission was added. The existing installed signed 0.1.0 bundle predates this patch and was not updated during the local test.

Regression check against the real WASM engine (constructs it and opens a WMP session with string compilation prohibited):

```sh
node --disallow-code-generation-from-strings scripts/test-engine-csp.mjs
```

For a new test IWA installation with a different generated origin, update the exact allowlist in `scripts/local-proxy.mjs` and the test script.

### Real Realeyes face-check and over-18 proof — 2026-11-30

**Passed end to end in the Local Test IWA.** The user completed the live Realeyes camera/consent flow on the hosted demo page. Its resulting credential offer was copied into the IWA's URI input (wrapped in `openid-credential-offer://?credential_offer_uri=...`). The IWA received the credential through the local relay.

For this earlier test the local adapter used `LocalStorageWalletStorage("realeyes-face-check")`, separate from the earlier synthetic test's `realeyes-example` namespace. The face-check namespace was confirmed empty before import. The synthetic credential was preserved, not deleted. The UI identifies this mode as **Real face-check wallet**.

The verifier's own **Pseudonym + over 18 (zero-knowledge)** preset was submitted to the IWA. The wallet generated and submitted the proof locally, and the verifier's completion page displayed:

- **Credential verified**.
- Issuer signature, holder binding, presentation, and issuer trust accepted.
- **ageOver: true**.
- A pseudonym, with the issuer identifier naming the Longfellow nym_auth circuit.

The face-derived credential remained present after reloading the IWA. Neither the estimated age/date nor the pseudonym/offer tokens are copied into this report.

**Cutoff limitation:** changing the age predicate's `le` to today's 18-year cutoff, `2008-11-30`, caused HTTP 400 during request creation. The unmodified server preset with `le: "2008-11-20"` succeeded. That cutoff is ten days stricter and still establishes over 18 on the test date. The error response did not explain why the updated date was refused; do not assume the server supports arbitrary cutoffs. No backend was changed.

The proof establishes an age bound on the issuer's face-estimation-derived credential, not an independently verified legal date of birth. The face check ran on the hosted Realeyes integration; credential storage and proof generation ran in the local IWA, with API calls relayed by the Mac process. This does not establish that the Realeyes SDK itself runs inside a signed IWA. Passkey adoption remains unverified.

### Embedded one-window prototype — local IWA 0.1.1

The local IWA now includes **Face check**, **Verify age**, and an offer/request input in the wallet window. `scripts/embedded-flows.js` embeds the existing HTTPS demo and verifier using ordinary credentialless iframes. The hosted SDK keeps its own origin; its executable code is not installed into the IWA bundle. The wallet and prover remain in the IWA. This is a single-window experience with manual copy/paste between the embedded service and the wallet input, not an automatic offer handoff.

The local manifest allows camera use only for self and the demo-web origin, and clipboard writing only for self and the two embedded origins. Frame loading is restricted to those HTTPS origins. Existing CSP string-compilation restrictions remain enabled; no Controlled Frame privileges or certificate exceptions were needed.

The 0.1.1 manifest update was applied in Chrome's IWA developer tool. The user completed the real face check inside the embedded frame. Its offer was copied into the wallet and imported successfully. To ensure this run used the newly issued credential, the local adapter now uses `LocalStorageWalletStorage("realeyes-embedded-face-check")`; the wallet showed **no credential yet** before import. Earlier credentials remain intact in their separate namespaces.

**Embedded full flow passed on 2026-11-30.** The embedded verifier's **Pseudonym + over 18 (zero-knowledge)** preset was copied into the same wallet input. The IWA generated and submitted the proof, and the verifier iframe reached `/vp/complete` with **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust. The circuit identifier named Longfellow. Issuance and proof-response relay requests returned HTTP 200. The success page was left open inside the IWA. The preset cutoff limitation above still applies. No personal claim values, offer tokens, or pseudonyms are included in this report.

Closing or reloading the wallet destroys the iframe's temporary browsing context. Keep it open while completing a face check and copying the generated offer. The existing face-derived wallet credential is preserved across the local manifest update.

### Automatic handoff prototype — local IWA 0.1.2

Source: [ve7jtb/sirosid-realeyes-demo](https://github.com/ve7jtb/sirosid-realeyes-demo), branch `codex/automatic-iwa-handoff`.

Start the optional mode with:

```sh
IWA_AUTOMATIC_HANDOFF=1 npm run local
```

Update the Local Test IWA through `chrome://iwa-dev/`, closing its window to finish the update, then reopen it. Version 0.1.2 adds `controlled-frame: ["self"]` to its manifest. This permission was explicitly approved for this Mac test. The signed 0.1.0 bundle is unchanged. Running without the environment variable serves the previous manual UI; removing the installed permission also requires a manifest update.

`controlled-flows.js` uses Chrome Controlled Frames to embed the two hosted services. Its isolated-world script reads only the rendered offer QR and verification request link. The QR is decoded locally with the bundled jsQR. It does not intercept camera data, clipboard contents, SDK state, cookies, or network response bodies. No upstream backend changes are needed.

**Face check and prove over 18** starts a fresh storage namespace, preserving earlier credentials. After the user completes the face check, the wallet imports that offer, opens the verifier, selects its own **Pseudonym + over 18** preset, generates the request, and submits the proof automatically. **Prove over 18 with stored credential** tests just the automatic proof leg. The result is confirmed against the embedded verifier's completion page, including `ageOver: true`.

The bridge restricts offer URLs to the exact issuer and request URLs/client IDs to the exact verifier. It validates the expected preset shape, rejects extra URL parameters, serializes wallet operations, and never automatically retries an already-attempted offer/request after an ambiguous failure. Polling stops after 15 minutes or a failure. **Stop automatic handoff** stops future steps; an in-flight wallet operation may already have reached the server. The bridge depends on the hosted UI structure and stops if that structure no longer matches. The age-cutoff limitation described above still applies.

**Verified on 2026-11-30:** Chrome installed local version 0.1.2. Clicking the stored-credential button automatically created the over-18 request and submitted a proof; the embedded verifier displayed **Credential verified** and **ageOver: true**. No copy/paste or manual preset selection was used. The subsequent fresh face check also passed end to end: after the user completed the camera step, the IWA automatically decoded and imported its offer, created and submitted the over-18 proof, and displayed **Verified — over 18. Credential import and proof completed automatically in this app.** The embedded verifier independently displayed **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust. The fresh namespace had been confirmed empty before this face check. No copy/paste or manual request handoff was used.

Checks passed:

```sh
node --test scripts/handoff-policy.test.mjs backend/iwa-cors.test.mjs
node --disallow-code-generation-from-strings scripts/test-engine-csp.mjs
node scripts/test-local-proxy.mjs
```

Reference: [Chrome Controlled Frame API](https://developer.chrome.com/docs/iwa/controlled-frame).

### Signed automatic-flow bundle — 0.2.1

Build with Node 24 or later:

```sh
npm run build:signed-auto
npm run signed-relay
```

Install/update `build/siros-mini-wallet.swbn` in Chrome's IWA developer tool. The original signing key and app identity are retained. The generated signed assets live in ignored `build/signed-app/`, leaving the development-proxy assets unchanged.

The signed app uses a bundled Direct Sockets adapter to reach a loopback-only TCP relay at `127.0.0.1:4319`. Chrome 158 requires `direct-sockets` and `loopback-network` manifest policies plus its device-services permission prompt. The older `direct-sockets-private` policy did not enable access in Chrome 158; version 0.2.1 corrects that. No browser flags, certificate exceptions, or CORS changes are needed for this transport. Controlled Frames remain limited by the integration code to the hosted demo and verifier.

The relay forwards only approved wallet API routes to the fixed HTTPS backend, validates TLS, refuses redirects, and bounds request/response sizes and connection lifetime. The historical signed 0.2.1/0.2.2 builds contain a local relay pairing token generated in ignored `private/signed-relay-token`; the relay checks it using constant-time comparison. Raw TCP does not carry a browser Origin, so this token is the authentication boundary. **This bundle is a locally paired test artifact: do not publish it with its token.** Signing keys, pairing tokens, and generated bundles remain outside Git. Public 0.2.3 and later instead ask for the local relay token at runtime, as described above. Older paired bundles are not published. Backend CORS would remove the need for this relay entirely.

Verified in Chrome on this Mac: the signed 0.2.1 update installed under the original bundle identity; secure-context, cross-origin isolation, storage, wallet/prover WASM, circuit pin, QR decoder, and live issuer metadata through the TCP relay all passed. The signed app has separate storage from the development app. A new face check is needed to test issuance and automatic proof in the signed app; the earlier full automatic success was in the development-proxy app.

Relay regression check (while the signed relay is running):

```sh
node scripts/test-signed-relay.mjs
```

It verifies rejection of bad authentication, foreign/unapproved routes, unsupported methods, invalid body bytes, and successful fragmented-request handling with live issuer metadata.

**Camera correction — signed 0.2.2:** the signed 0.2.1 manifest inadvertently allowed camera only for `self`, unlike the working development manifest. Version 0.2.2 also allows the exact Realeyes demo origin, `https://sirosid-realeyes-demo-web.fly.dev`. Chrome installed this update under the same signed identity. The user completed the camera check after this correction. The signed 0.2.2 IWA automatically imported the newly issued credential and submitted the over-18 proof. Its status displayed **Verified — over 18. Credential import and proof completed automatically in this app.** The embedded verifier at `/vp/complete` independently displayed **Credential verified**, **ageOver: true**, and acceptance of issuer signature, holder binding, presentation, and issuer trust. This confirms the full automatic flow in the signed app under its original signed origin, using the authenticated loopback relay. No copy/paste was used. Verified on 2026-11-30; no personal claim values or pseudonyms are recorded here.
