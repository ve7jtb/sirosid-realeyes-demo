# SIROS team handoff — Mini-wallet IWA 0.2.4

The signed mini-wallet IWA prototype is available in **[release 0.2.4](https://github.com/ve7jtb/sirosid-realeyes-demo/releases/tag/v0.2.4)**, with the bundle, SHA-256 checksum, and test results.

## What we tested

In Chrome 158 on macOS, version 0.2.3 passed real Realeyes face-check issuance, automatic credential import, and automatic over-18 proof inside the IWA.

In 0.2.4, we verified camera-free presentation of that stored credential from a separate Chrome verifier: **HAIP → Direct link** opens the wallet, and after **Present to SIROS verifier**, the separate tab returns **Credential verified / ageOver: true**. Issuer signature, holder binding, presentation, and issuer trust were accepted.

The follow-up test verified the public download's checksum and confirmed it matched the previously installed/tested bundle. Chrome declined reinstalling the same version, so the test used the existing 0.2.4 installation. No camera, presentation-request copy/paste, or new pairing prompt was needed in that session. This was a presentation retest, not a clean-install or fresh face-check test. All 17 automated protocol, handoff, pairing, and CORS tests pass.

## Getting started

1. Download `siros-mini-wallet-0.2.4.swbn` and `SHA256SUMS` from the release. In the download directory, verify with:

   ```sh
   shasum -a 256 -c SHA256SUMS
   ```

2. With Node 24+ installed, clone the repository and start the local relay:

   ```sh
   git clone https://github.com/ve7jtb/sirosid-realeyes-demo.git
   cd sirosid-realeyes-demo
   npm ci
   npm run signed-relay
   ```

   Keep this terminal running. The relay listens on `127.0.0.1:4319`.

3. In Chrome's `chrome://flags/`, enable **Isolated Web Apps** and **Isolated Web App Developer Mode**, then relaunch Chrome. Open `chrome://iwa-dev/` and install the downloaded `.swbn`. Use **Update** for an existing installation; close/reopen the wallet if needed to complete an update. Download the published bundle to retain the documented signing identity: building from a fresh checkout generates a different identity.

4. Allow the app's requested device-services access for the local relay. In another terminal in the repository, run:

   ```sh
   cat private/signed-relay-token
   ```

   Enter that code when the wallet prompts for pairing. Keep it private; do not post it to GitHub or send it to the team. Each tester uses their own local token. Pairing is stored for the app session and may be needed again after closing the app.

5. Choose **Check installation**, then **Face check and prove over 18**. Complete the camera step; credential import and proof follow automatically.

6. To present without a camera, open the [SIROS verifier](https://sirosid-realeyes-siros-verifier.fly.dev/) in a fresh separate Chrome tab. Select **Pseudonym + over 18 (zero-knowledge)**, set **Wallet URI scheme** to **haip**, and choose **Direct link → Open the presentation request in your wallet**. Accept Chrome's wallet launch prompts if shown, then click **Present to SIROS verifier** in the IWA. Read the result in the original Chrome tab.

See the [protocol-handler walkthrough](protocol-handler-handoff.md) for integration snippets, including an “Open in SIROS Mini-wallet” link. The live browser test used HAIP; the dedicated `web+siroswallet` scheme is parser-tested only.

## ChromeOS installation — partial validation

ChromeOS supports signed IWAs, so the same published 0.2.4 `.swbn` is the candidate bundle for Chromebook testing. **Installation and HAIP launch have been tested on Chrome 150 LTS; relay access failed, and camera issuance and proof acceptance remain unvalidated.** See the compatibility-build findings below. See [Google's IWA developer-mode installation guide](https://chromeos.dev/en/tutorials/getting-started-with-isolated-web-apps/1).

1. Use an up-to-date ChromeOS version. Enable the **Linux development environment** in ChromeOS settings and open its Terminal. On a managed Chromebook, administrator policy may restrict Linux or IWA development installation.
2. Download the release bundle and `SHA256SUMS`. Make them available to Linux (for example, copy them into **Linux files** in the Files app), then run `sha256sum -c SHA256SUMS` in that directory.
3. Install Git and Node 24+ in the Linux environment, then run the clone, `npm ci`, and `npm run signed-relay` commands from the getting-started section above. Keep the relay terminal running.
4. In the main ChromeOS browser, enable the IWA developer-mode flag at `chrome://flags/#enable-isolated-web-app-dev-mode` and the **Isolated Web Apps** flag if available and needed, then relaunch. This is Chrome's IWA development setting; it does **not** require switching the Chromebook itself into OS Developer Mode.
5. Open `chrome://iwa-dev/` and install the downloaded signed bundle. On versions using the older interface, look for **Install IWA from Signed Web Bundle** in `chrome://web-app-internals/`, as described in Google's guide.
6. Allow the wallet's requested device-services access, retrieve your local token with `cat private/signed-relay-token` in the Linux checkout, and pair when prompted. Run **Check installation** before attempting the face-check or separate-verifier flows above.

**Relay caveat:** ChromeOS documents forwarding Linux development servers to the main browser's localhost, but this wallet uses a raw TCP Direct Socket to the fixed address `127.0.0.1:4319`. The documented web-server forwarding does not establish that this connection works unchanged across the ChromeOS/Linux boundary. Treat relay connectivity as an explicit test prerequisite, not a confirmed capability. See [ChromeOS local-server documentation](https://developers.google.com/chromeos/app-development/develop/web-environment).

If the relay connection fails, record the installation diagnostic result before proceeding; pairing alone does not prove connectivity. We may need a ChromeOS-specific forwarding or client adjustment. Once backend CORS support and the direct-backend client update are available, the Linux environment and local relay would no longer be needed for this wallet.

### Chrome 150 compatibility build — test pending

The initial ChromeOS test on Chrome 150.0.7871.289 LTS installed and launched signed 0.2.4 successfully. Storage, wallet/prover WASM, circuit, and QR-decoder checks passed. A HAIP direct link from a separate Chrome verifier reached the IWA's request confirmation panel. The issuer-metadata relay check failed with **Access to local network is blocked**, so credential issuance and over-18 proof acceptance were not completed on ChromeOS.

Chrome 150's Direct Sockets implementation requires the legacy `direct-sockets-private` permission. The ordinary 0.2.4 bundle uses the newer `loopback-network` permission. An explicit compatibility build uses the legacy permission and version **0.2.5**:

```sh
npm run build:signed-auto -- --chrome150
```

This preserves the signing identity when built with the maintainer's existing key. It is specifically for Chrome 150 testing, not a replacement for the newer-Chrome build. The broader legacy permission is declared only in this build; wallet code still connects exclusively to the authenticated relay at `127.0.0.1:4319`. Installation and end-to-end validation of this compatibility build are pending. The Linux forwarding behavior remains unverified until the relay diagnostic passes.

## Backend changes to remove the relay

The relay is currently needed because the backend APIs do not allow the signed IWA's origin. The backend needs CORS support for this exact origin:

```text
isolated-app://x6dzmwbb2ywnoq65m25obtu34mxyuk56434hqy5h5yeimjrxgoxqaaic
```

That includes OPTIONS/preflight handling, the required authorization/DPoP request headers, and exposed response headers. A client update must then call the APIs directly; backend CORS alone does not reroute the installed bundle.

The **[exact backend CORS configuration and client migration steps](backend-cors-for-signed-iwa.md)** include [sample middleware](../backend/iwa-cors.mjs). No remote backend changes have been deployed.

## Prototype limits

This is a development prototype. Credentials and holder keys remain in unencrypted local storage; external-wallet Save and passkey protection are incomplete. The verifier's unchanged age preset was used. The tests do not establish support for arbitrary verifier origins or full HAIP conformance.
