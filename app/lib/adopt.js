// The adopt flow: the page's mini-wallet becomes a permanent wallet on a
// go-wallet-backend (its AS, its storage, its PDP-proxy for the authz).
//
// The arc the design brief draws:
//   receive a credential (unencrypted, no onboarding) → ask the user
//   "add a permanent wallet?" → set a passkey (the AS's WebAuthn
//   registration) → MOVE the credential into the wallet → from then on
//   the wallet's authz is the backend's PDP-proxy (the AuthZEN
//   evaluation through the backend's /v1/evaluate).
//
// Every UI decision stays the page's: the ask and the WebAuthn ceremony
// arrive as callbacks. The PRIVATE-DATA CIPHER is the pluggable slot for
// the private-data library (@smncd's: the passkey's PRF-derived key
// wrapping the blob) — until it lands the NullCipher stores the blob as
// the backend's opaque bytes, the same accepted posture as the
// unencrypted localStorage phase, upgraded to a server-side account.
import { AuthzenTrustPlugin } from "./trust.js";
// ── The tagged-binary wire format ────────────────────────────────────────
// The backend serializes WebAuthn's binary members (challenge, user.id,
// the credential's rawId/attestationObject…) as {"$b64u": "…"} tags —
// the wallet-frontend's jsonParseTaggedBinary/jsonStringifyTaggedBinary
// pair. Both directions, verbatim semantics.
function fromBase64Url(value) {
    const pad = value.length % 4 === 2 ? "==" : value.length % 4 === 3 ? "=" : "";
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1)
        out[i] = binary.charCodeAt(i);
    return out;
}
function toBase64Url(bytes) {
    let binary = "";
    for (const b of bytes)
        binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** Revive every {"$b64u"} tag into its Uint8Array (the begin responses). */
export function reviveTaggedBinary(value) {
    if (Array.isArray(value))
        return value.map((v) => reviveTaggedBinary(v));
    if (value && typeof value === "object") {
        const record = value;
        const tag = record["$b64u"];
        if (typeof tag === "string")
            return fromBase64Url(tag);
        const out = {};
        for (const [k, v] of Object.entries(record))
            out[k] = reviveTaggedBinary(v);
        return out;
    }
    return value;
}
/** Stringify with the buffers tagged (the finish requests: the
 *  ceremony's answer carries ArrayBuffers JSON cannot express). */
export function stringifyWithTaggedBinary(value) {
    return JSON.stringify(value, function replacer(key, val) {
        const at = this[key];
        // BOTH binary shapes: the tagged helpers' Uint8Array AND the raw
        // ArrayBuffer members navigator.credentials.create returns (rawId,
        // attestationObject, clientDataJSON) — the ArrayBuffer alone
        // serialized as {} and the AS could not verify the registration.
        if (at instanceof Uint8Array)
            return { $b64u: toBase64Url(at) };
        if (at instanceof ArrayBuffer)
            return { $b64u: toBase64Url(new Uint8Array(at)) };
        return val;
    });
}
export class NullCipher {
    async wrap(records) {
        return new TextEncoder().encode(JSON.stringify(records));
    }
    async unwrap(blob) {
        return JSON.parse(new TextDecoder().decode(blob));
    }
}
/** The go-wallet-backend target: the passkey AS, the private-data store,
 *  the PDP-proxy — the shapes the wallet-frontend drives today. */
export class GoWalletBackendTarget {
    backend;
    #tenantId;
    #sessionHeaders = {};
    /** The records as of the last 200/POST — the 304 answer. */
    #lastRecords = {};
    /** The fetch credentials mode: "include" in cookie-session mode (the
     *  browser attaches the cookie), "same-origin" otherwise. The manual
     *  Cookie header was a forbidden-header silent no-op in browsers. */
    #credentials = "same-origin";
    #etag;
    /** The write queue: the blob is read-modify-write, so two overlapping
     *  put/del calls on ONE target must not interleave their reads (the
     *  later read would miss the earlier write and drop its key). Every
     *  mutating call rides this chain; reads stay parallel. */
    #writes = Promise.resolve();
    #accessToken = null;
    constructor(backend, tenantId = "default") {
        this.backend = backend.replace(/\/$/, "");
        this.#tenantId = tenantId;
    }
    async registerPasskey(ui) {
        // The begin: the creation options (the AS mints the challenge).
        const begin = await this.#post("/auth/passkey/register/begin", {
            tenantId: this.#tenantId,
        }, { "X-Token-Mode": "session", "X-Tenant-ID": this.#tenantId });
        // The page's ceremony over the options the backend built: the
        // register begin's createOptions (the {publicKey: …} envelope the
        // wallet-frontend spreads into navigator.credentials.create), the
        // $b64u-tagged binary members revived into Uint8Arrays.
        const options = reviveTaggedBinary(begin.createOptions ?? begin.getOptions ?? begin);
        const credential = await ui.create(options);
        // The finish: the ceremony's answer establishes the session.
        // The ceremony's answer carries ArrayBuffers JSON cannot express —
        // the tagged-binary stringify crosses them (the frontend's
        // jsonStringifyTaggedBinary shape).
        const finish = await this.#postRaw("/auth/passkey/register/finish", stringifyWithTaggedBinary({
            challengeId: begin.challengeId,
            credential,
        }), { "X-Token-Mode": "session", "X-Tenant-ID": this.#tenantId });
        const token = typeof finish.token === "string" ? finish.token : undefined;
        const session = typeof finish.session === "string" ? finish.session : undefined;
        if (token)
            this.#sessionHeaders.Authorization = `Bearer ${token}`;
        else if (session) {
            // Session-cookie mode: the browser attaches the cookie itself
            // (credentials: "include" on every backend call). `Cookie` is a
            // forbidden header name — fetch() strips it in every browser, so
            // the manual header left every later call unauthenticated.
            this.#credentials = "include";
        }
        this.#accessToken = token ?? null;
        // A non-JSON (or account-less) finish is a FAILURE — a 200 with no
        // account named no session; answering "" made the adopt "succeed"
        // against a backend that never registered anything.
        const account = finish.uuid ?? finish.account;
        if (typeof account !== "string" || !account) {
            throw new Error("the backend's register finish named no account");
        }
        return { account };
    }
    sessionToken() {
        // The registered session's token: the finish's access token, or a
        // fresh mint through /auth/token when the finish established the
        // session cookie alone.
        return async () => {
            if (this.#accessToken)
                return this.#accessToken;
            const answer = await this.#post("/auth/token", { aud: "wallet-backend" }, {
                "X-Token-Mode": "token",
                "X-Tenant-ID": this.#tenantId,
            });
            const token = typeof answer.token === "string" ? answer.token : (typeof answer.access_token === "string" ? answer.access_token : null);
            if (token)
                this.#accessToken = token;
            return token;
        };
    }
    storage(cipher) {
        const target = this;
        return {
            async get(key) {
                const records = await target.#readRecords(cipher);
                return records[key] ?? null;
            },
            async put(key, value) {
                return target.#serializeWrite(() => async () => {
                    const records = await target.#readRecords(cipher);
                    records[key] = value;
                    await target.#writeRecords(records, cipher);
                });
            },
            async del(key) {
                return target.#serializeWrite(() => async () => {
                    const records = await target.#readRecords(cipher);
                    delete records[key];
                    await target.#writeRecords(records, cipher);
                });
            },
            async list(prefix) {
                const records = await target.#readRecords(cipher);
                const keys = Object.keys(records);
                return prefix === undefined ? keys : keys.filter((k) => k.startsWith(prefix));
            },
        };
    }
    /** One mutating call at a time, in call order: the chain holds the
     *  previous write's outcome (a failure must not break the chain). */
    #serializeWrite(build) {
        const run = this.#writes.then(build(), build());
        this.#writes = run.catch(() => { });
        return run;
    }
    trustPlugin() {
        return new AuthzenTrustPlugin(`${this.backend}/v1/evaluate`);
    }
    async #readRecords(cipher) {
        const response = await fetch(`${this.backend}/user/session/private-data`, {
            headers: { ...this.#sessionHeaders, ...(this.#etag ? { "If-None-Match": this.#etag } : {}) },
            credentials: this.#credentials,
        });
        // 304 means UNCHANGED SINCE OUR LAST READ: the correct answer is the
        // cached records, not {} — a {} here made the next put rewrite the
        // blob with one key and silently drop every other record. The cache
        // is a copy: the caller mutates, and a failed write must not have
        // poisoned it.
        if (response.status === 304)
            return { ...this.#lastRecords };
        // 404 is the server saying NOTHING IS STORED (a first read, or a
        // server-side wipe): the honest answer is empty — answering the cache
        // would resurrect stale records the backend just dropped. The cache
        // and the etag go with them.
        if (response.status === 404) {
            this.#lastRecords = {};
            this.#etag = undefined;
            return {};
        }
        if (!response.ok)
            throw new Error(`the backend's private-data answered ${response.status}`);
        const etag = response.headers.get("ETag");
        if (etag)
            this.#etag = etag;
        const body = (await response.json());
        const blob = body.privateData?.data;
        this.#lastRecords = blob ? await cipher.unwrap(new Uint8Array(blob)) : {};
        return { ...this.#lastRecords };
    }
    async #writeRecords(records, cipher) {
        const blob = await cipher.wrap(records);
        // The bytes as the backend's opaque payload (the wallet-frontend's
        // serialization shape: the data member carrying the blob's bytes).
        const data = Array.from(blob);
        const response = await fetch(`${this.backend}/user/session/private-data`, {
            method: "POST",
            headers: {
                ...this.#sessionHeaders,
                "Content-Type": "application/json",
                ...(this.#etag ? { "If-Match": this.#etag } : {}),
            },
            body: JSON.stringify({ privateData: { data } }),
            credentials: this.#credentials,
        });
        if (!response.ok)
            throw new Error(`the backend's private-data write answered ${response.status}`);
        const etag = response.headers.get("ETag");
        if (etag)
            this.#etag = etag;
        this.#lastRecords = { ...records };
    }
    async #post(path, body, headers) {
        return this.#postRaw(path, JSON.stringify(body), headers);
    }
    async #postRaw(path, body, headers) {
        const response = await fetch(`${this.backend}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...headers },
            body,
            credentials: this.#credentials,
        });
        if (!response.ok) {
            // The answer's message rides the error — the diagnostics need it.
            const text = await response.text().catch(() => "");
            throw new Error(`the backend's ${path} answered ${response.status}: ${text.slice(0, 200)}`);
        }
        return (await response.json().catch(() => ({})));
    }
}
