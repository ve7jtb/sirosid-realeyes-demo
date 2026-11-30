# Backend CORS changes for the signed mini-wallet IWA

Prepared 2026-11-30 for the SIROS/Realeyes backend maintainers.

## Requested change and scope

Enable browser access from the signed wallet to the **existing HTTPS mini-wallet API gateway**:

```text
https://sirosid-realeyes-mini-wallet.fly.dev
```

Allow exactly this wallet origin, with no trailing slash:

```text
isolated-app://x6dzmwbb2ywnoq65m25obtu34mxyuk56434hqy5h5yeimjrxgoxqaaic
```

This is the original signed app identity, successfully tested through version 0.2.2. Updating the bundle with the same signing key preserves the origin. It is not the development-proxy app's origin. Match this literal string; do not require an HTTPS scheme, substitute `null`, allow all `isolated-app:` origins, use suffix matching, or reflect arbitrary incoming origins.

The desired path is:

```text
Signed IWA → HTTPS mini-wallet /api/* → existing issuer/verifier upstreams
```

The Mac relay disappears, but the existing server-side API gateway remains. With that architecture, only the mini-wallet API gateway needs this CORS change. The issuer, verifier and face-check services do not need new CORS rules for the IWA: issuer/verifier API traffic is already rewritten through the gateway, and the embedded pages continue using their own HTTPS origins. Calling the issuer/verifier directly would be a separate integration requiring CORS on each destination.

**Status:** no backend changes have been deployed or verified. We do not have the backend checkout or Fly deployment access. The bundled Node middleware below is an integration candidate with local tests, not a patch against their unavailable source. The signed 0.2.2 app currently still requires the Mac relay; it also needs the client update described below.

## Routes and methods

Apply the policy to these existing route families, before authentication, request routing, proxying, and error response generation:

| Gateway route | Purpose / examples |
| --- | --- |
| `/api/issuer` and descendants | Offer fetch; `/.well-known/openid-credential-issuer`; `/.well-known/oauth-authorization-server`; `/token`; `/nonce`; `/credential` |
| `/api/verifier` and descendants | Signed authorization request at `/vp/request/<id>`; proof submission at `/vp/response/<id>`; other existing verifier proxy calls |
| `/api/mint` | Optional synthetic demo issuance, not required for the real camera flow |
| `/api/verify/start` | Existing wallet convenience verification flow |
| `/api/verify/session/<id>/status` | Convenience-flow polling |
| `/api/verify/session/<id>/complete` | Convenience-flow completion |

These are gateway paths: for example the actual token endpoint is `/api/issuer/token`, not `/token`. The real automatic face-check flow uses the issuer and verifier families; the last four entries preserve the other existing wallet features.

Allow actual methods `GET`, `HEAD`, and `POST`. Handle CORS `OPTIONS` locally. This does not add new application routes or authorize methods that an individual route does not implement. Do not extend the policy to unrelated administration endpoints. The supplied matcher covers the existing issuer/verifier proxy namespaces; if those namespaces also contain privileged administrative routes in the actual backend, exclude those routes when integrating.

## Exact HTTP behavior

For an allowed-origin preflight, accept a requested method in `GET, HEAD, POST` and a requested-header subset of:

```text
Accept, Content-Type, Authorization, DPoP
```

Header-name comparison is case-insensitive. Do not require an access token, DPoP proof, session cookie, or CSRF token on the preflight itself; it carries requested header **names**, not those application credentials. Do not forward OPTIONS to the issuer/verifier or redirect it to a login page.

Return:

```http
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: isolated-app://x6dzmwbb2ywnoq65m25obtu34mxyuk56434hqy5h5yeimjrxgoxqaaic
Access-Control-Allow-Methods: GET, HEAD, POST
Access-Control-Allow-Headers: accept, authorization, content-type, dpop
Access-Control-Max-Age: 600
Vary: Origin, Access-Control-Request-Method, Access-Control-Request-Headers
```

For every allowed-origin GET/HEAD/POST response on those routes, return:

```http
Access-Control-Allow-Origin: isolated-app://x6dzmwbb2ywnoq65m25obtu34mxyuk56434hqy5h5yeimjrxgoxqaaic
Access-Control-Expose-Headers: DPoP-Nonce, WWW-Authenticate, Location
Vary: Origin
```

Keep the application's original status, content type, body and protocol headers. These CORS headers must survive 400/401 challenge responses, authorization failures, 404/429 responses, and application/proxy 5xx errors—not just successful responses. Otherwise Chrome hides the response from the engine, preventing protocol error handling or a DPoP nonce retry. `Content-Type` is already CORS-safelisted; the three exposed headers above are explicitly exposed for the wallet's response-header adapter. Exposure does not make Fetch's manual cross-origin redirect responses readable; avoid redirecting these API calls.

Merge `Vary` with existing values such as `Accept-Encoding`; do not overwrite them. Preserve `Vary: *` if present. Set `Vary: Origin` on the covered API routes even when the request has no Origin or an unapproved Origin. Return only one `Access-Control-Allow-Origin` value: upstream proxy headers and global middleware must not append a second value or overwrite it with `*`.

Do **not** add `Access-Control-Allow-Credentials: true`. This integration uses explicit Authorization/DPoP headers, not browser cookies. The direct client should use `credentials: 'omit'`. If the real backend requires cookie sessions for these endpoints, that is an additional design change to resolve with the maintainers; cookie-based access has not been tested here.

Reject an allowed-origin preflight requesting an unsupported method/header with 403 and no allow-origin grant. For other origins, leave the existing website CORS policy intact; this addition grants them nothing. CORS is a browser response-access rule, not authentication: keep all existing token, DPoP, nonce, signature, session and replay checks on actual requests. If a Fetch Metadata/CSRF middleware rejects all cross-site requests, add a narrow exception for these exact-origin API requests and their preflights while retaining protocol authentication. Do not globally disable those checks.

The header semantics follow the [Fetch Standard's CORS protocol](https://fetch.spec.whatwg.org/#http-cors-protocol). The origin, route families and protocol headers above are specific to this project's client and relay implementation.

## Ready-to-integrate Node middleware

Use [`backend/iwa-cors.mjs`](../backend/iwa-cors.mjs), which exports `handleIwaCors(req, res)` and the exact `IWA_ORIGIN` constant. It handles approved preflights and adds actual-response headers without changing application responses. Local tests are in [`backend/iwa-cors.test.mjs`](../backend/iwa-cors.test.mjs).

Express-style placement:

```js
import { handleIwaCors } from './backend/iwa-cors.mjs';

// Register before auth/CSRF middleware, API routers and proxy handlers.
app.use((req, res, next) => {
  if (handleIwaCors(req, res)) return;
  next();
});

// Existing authentication, routes, proxy handlers and error handlers follow.
```

Plain Node placement:

```js
http.createServer((req, res) => {
  if (handleIwaCors(req, res)) return;
  existingRequestHandler(req, res);
});
```

The middleware expects `req.url` to contain the full `/api/...` path. Mounting it under `/api` in Express can strip that prefix; use the top-level placement above or adapt it to `req.originalUrl`. A later proxy `writeHead()` or global CORS layer can replace headers already set: integrate the policy into final response handling if necessary, and test the final externally visible response. Errors generated by an ingress before the Node app will need equivalent header handling at that layer if browser-readable errors are required there.

The gateway must continue forwarding the engine's request method/body bytes, `Content-Type`, `Accept`, `Authorization`, and `DPoP`, and returning `DPoP-Nonce`, `WWW-Authenticate` and `Location` when supplied upstream. Keep existing public issuer identifiers and signed request/response URIs unchanged. CORS does not justify rewriting OAuth metadata, the DPoP `htu` claim, credential offers, or signed authorization request contents; retain the proxy behavior already exercised successfully through the Mac relay.

## Maintainer verification commands

These checks need no real credentials and do not submit issuance/proof requests:

```sh
IWA_ORIGIN='isolated-app://x6dzmwbb2ywnoq65m25obtu34mxyuk56434hqy5h5yeimjrxgoxqaaic'
API_BASE='https://sirosid-realeyes-mini-wallet.fly.dev'

# Successful readable metadata response: expect 200 plus exact ACAO and Vary.
curl -sS -D - -o /dev/null \
  -H "Origin: $IWA_ORIGIN" \
  "$API_BASE/api/issuer/.well-known/openid-credential-issuer"

# OPTIONS only; no token request is submitted. Expect 204 and preflight headers.
curl -sS -D - -o /dev/null -X OPTIONS \
  -H "Origin: $IWA_ORIGIN" \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,content-type,dpop' \
  "$API_BASE/api/issuer/token"

# Repeat that OPTIONS request for /api/issuer/credential and
# /api/verifier/vp/response/cors-probe (no actual POST).

# Negative origin: must not receive an allow-origin grant for this origin.
curl -sS -D - -o /dev/null \
  -H 'Origin: https://unapproved.example' \
  "$API_BASE/api/issuer/.well-known/openid-credential-issuer"

# Negative method: expect 403 with no allow-origin grant.
curl -sS -D - -o /dev/null -X OPTIONS \
  -H "Origin: $IWA_ORIGIN" \
  -H 'Access-Control-Request-Method: DELETE' \
  "$API_BASE/api/issuer/token"

# Nonexistent offer: preserve the backend error status/body and add CORS headers.
curl -sS -D - -o /dev/null \
  -H "Origin: $IWA_ORIGIN" \
  "$API_BASE/api/issuer/credential-offer/cors-probe-nonexistent"
```

Also exercise a controlled 401/DPoP nonce challenge and a proxy error in backend integration tests, verifying the exposed headers and CORS headers on the final response. Run the supplied middleware unit tests with `node --test backend/iwa-cors.test.mjs`. Curl verifies headers but does not enforce CORS; final acceptance requires the signed Chrome app test below.

## Wallet changes after deployment

Backend CORS alone will not reroute the installed 0.2.2 bundle. Build and sign a new version with the existing key that:

1. Preserves the automatic Controlled Frame UI, camera allowlist, QR decoder, WASM patches and per-flow storage handling.
2. Replaces the `signed-fetch.js` TCP transport with native `fetch`, targeting `https://sirosid-realeyes-mini-wallet.fly.dev`. Keep the existing issuer/verifier-to-`/api/issuer` and `/api/verifier` URL rewriting in `pageFetch`. Use `credentials: 'omit'` and normal CORS mode; `no-cors` would yield opaque, unusable responses.
3. Adds that exact HTTPS origin to the signed bundle's CSP `connect-src`, alongside `'self'`. Version 0.2.2 currently has `connect-src 'self'`; a native Fetch call would otherwise be blocked before CORS is evaluated.
4. Removes `direct-sockets` and `loopback-network` from the manifest, and removes `signed-fetch.js` and the generated `relay-config.js` pairing token from the bundle. Retain `controlled-frame`, `cross-origin-isolated`, and the camera policy required for the embedded face check.
5. Points the installation diagnostic's metadata check at the HTTPS gateway. Do not simply use the old `npm run build` target: that target packages the original manual 0.1.0 UI, not the automatic no-relay flow. A new build mode/update is still required.

Then stop both Mac relay processes for the acceptance test. In the newly installed signed app, verify metadata connectivity, complete a fresh real face check, and confirm automatic credential import followed by **Credential verified** and **ageOver: true** in the embedded verifier. Confirm network requests go directly to the HTTPS gateway, no loopback service is contacted, and no Direct Sockets/loopback permission is needed. Recheck DPoP challenge/error handling with browser-visible responses.

The face-derived age claim and the verifier preset's existing cutoff limitations remain unchanged by this CORS change. Passkey adoption and production trust-policy changes are outside this handoff.
