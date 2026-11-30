// The zkp presenter seam: the library's default answer to the engine's
// `vp` ask, over the browser presenter wasm (proving/siros-zkp-req-wasm,
// wasm-pack --target web) and the Longfellow circuits artifact the page
// serves. The page's CONSENT stays the page's (the separate consent ask);
// a page providing its own `ui.vp` replaces this construction entirely.
//
// The chain mirrors the Kotlin/Swift presenters exactly (the same wasm
// module the conformance page uses):
//
//   prepare(query, metadata, credential, seed, handover, verifier_id)
//     → dataToSign → the DEVICE KEY's ES256 (WebCrypto; the key never
//     crosses the wasm boundary) → job → prove → assemble → vpTokenJson
//
// The handover is OpenID4VP 1.0 B.2.6.1's redirect form, built from the
// engine's verified facts:
//   ["OpenID4VPHandover", SHA-256(cbor([client_id, nonce, thumbprint,
//                                       response_uri]))]
// the thumbprint the engine passed (base64url of RFC 7638's digest),
// null when the request carried no response encryption.
// ── The host-ask shapes ─────────────────────────────────────────────────
/**
 * The engine's host asks serialize raw-JSON members as JS **Map**
 * objects (serde_wasm_bindgen's default), not plain objects — a host
 * that reads `params.dcql_query.credentials` sees undefined and every
 * zkp query reads as empty (the typed STRUCT members — the verifier
 * info, the selections — arrive as plain objects; only the raw
 * `serde_json::Value` members are Maps). This adapter reads both.
 */
export const asRecord = (value) => {
    const deep = fromEngineJson(value);
    return deep && typeof deep === "object" && !Array.isArray(deep)
        ? deep
        : null;
};
/**
 * The engine's raw-JSON members serialize as JS Maps RECURSIVELY — a
 * nested DCQL credential query is a Map too, and `JSON.stringify(Map)`
 * silently answers `{}`. This walks the whole value and rebuilds plain
 * objects; use it for EVERY raw-JSON member the host asks carry.
 */
export const fromEngineJson = (value) => {
    if (value instanceof Map) {
        const out = {};
        for (const [key, member] of value)
            out[String(key)] = fromEngineJson(member);
        return out;
    }
    if (Array.isArray(value))
        return value.map(fromEngineJson);
    if (value && typeof value === "object") {
        const entries = Object.entries(value);
        // serde_wasm_bindgen wraps raw JSON numbers in its internal tagged
        // object — a `ver: 1` param arrives as {"$serde_json::private::Number":"1"}
        // and a strict parser reads an object where the number belongs
        // (found live: the presenter refused the query as dcql_malformed).
        // Unwrap the artifact back to the number it is.
        const [firstKey, firstValue] = entries[0] ?? [];
        if (entries.length === 1 && firstKey === "$serde_json::private::Number") {
            const parsed = Number(firstValue);
            if (Number.isFinite(parsed))
                return parsed;
        }
        const out = {};
        for (const [key, member] of entries)
            out[key] = fromEngineJson(member);
        return out;
    }
    return value;
};
// ── The small codecs the handover needs (definite-length CBOR) ──────────
const cborHead = (major, length) => {
    if (length < 24)
        return [major * 0x20 + length];
    if (length < 0x100)
        return [major * 0x20 + 24, length];
    throw new Error("cbor: length beyond this encoder's needs");
};
const cborText = (value) => {
    const bytes = new TextEncoder().encode(value);
    return new Uint8Array([...cborHead(3, bytes.length), ...bytes]);
};
const cborBytes = (value) => new Uint8Array([...cborHead(2, value.length), ...value]);
const cborNull = () => new Uint8Array([0xf6]);
const cborArray = (items) => {
    const head = cborHead(4, items.length);
    const total = items.reduce((n, item) => n + item.length, 0);
    const out = new Uint8Array(head.length + total);
    out.set(head, 0);
    let at = head.length;
    for (const item of items) {
        out.set(item, at);
        at += item.length;
    }
    return out;
};
const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
/** base64url (unpadded) decode — the thumbprint and the seed's opening. */
const fromBase64Url = (value) => {
    const pad = value.length % 4 === 2 ? "==" : value.length % 4 === 3 ? "=" : "";
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1)
        out[i] = binary.charCodeAt(i);
    return out;
};
/**
 * OpenID4VP 1.0 B.2.6.1's `OpenID4VPHandover`, the redirect channel's
 * binding: `["OpenID4VPHandover", SHA-256(cbor([client_id, nonce,
 * thumbprint, response_uri]))]` — the thumbprint null when the request
 * carried no response encryption (the engine passed it empty).
 */
export async function openId4VpHandover(clientId, nonce, thumbprintB64u, responseUri) {
    const thumbprint = thumbprintB64u ? cborBytes(fromBase64Url(thumbprintB64u)) : cborNull();
    const info = cborArray([cborText(clientId), cborText(nonce), thumbprint, cborText(responseUri)]);
    const digest = await sha256(info);
    return cborArray([cborText("OpenID4VPHandover"), cborBytes(new Uint8Array(digest))]);
}
/** The record's `vct`, from the sd-jwt payload's UNVERIFIED decode —
 *  a filter input, never a trust decision (the proof construction
 *  verifies everything later; a wrong pick here only wastes a flow,
 *  it never proves a lie). Null when the record does not decode one
 *  (an mdoc record, a malformed payload): a query that names
 *  `vct_values` does not accept it. */
function unverifiedVctOf(record) {
    const credential = typeof record?.credential === "string" ? record.credential : "";
    if (!credential)
        return null;
    const segments = credential.split(".");
    if (segments.length < 2)
        return null;
    try {
        const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(segments[1])));
        const vct = payload.vct;
        return typeof vct === "string" ? vct : null;
    }
    catch {
        return null;
    }
}
/** The first stored record a DCQL query's own filter accepts — the
 *  default selection's pick (a wallet that accumulates credentials
 *  still presents; `ui.match` decides for pages that want the choice).
 *  The filter is the query's declared shape: `format` (the record's
 *  must equal it, when the query names one) and `meta.vct_values` (the
 *  record's unverified `vct` must be among them, when the query names
 *  them — an sd-jwt-shaped filter; an mdoc record does not decode one
 *  and does not pass it). An mdoc query's `doctype_values` is not
 *  cheaply decodable from the stored record — it accepts on `format`
 *  alone, and a page that needs it tighter supplies `ui.match`. */
function firstAccepted(query, records) {
    const meta = asRecord(query.meta);
    // The formats this query's own filter accepts: the query's format —
    // and, for the zkp_req ask, the SOURCE format it names in
    // meta.source_format. A zkp_req query is a proof-format ASK satisfied
    // BY a stored credential of the source format: the nym_auth query
    // (format zkp_req, meta.source_format mso_mdoc) presents the stored
    // mso_mdoc record — strict format equality can never accept it, which
    // unselected every zkp_req presentation on 0.7.2 (found live at the
    // realeyes demo: the flow answered no_matching_credential for one and
    // two held credentials alike).
    const acceptedFormats = new Set([query.format, meta?.source_format].filter((value) => typeof value === "string"));
    const vctValues = Array.isArray(meta?.vct_values)
        ? meta.vct_values.filter((value) => typeof value === "string")
        : [];
    for (const { key, record } of records) {
        if (!record)
            continue;
        const recordFormat = record.format;
        if (acceptedFormats.size > 0) {
            if (typeof recordFormat !== "string" || !acceptedFormats.has(recordFormat))
                continue;
        }
        if (vctValues.length > 0) {
            const vct = unverifiedVctOf(record);
            if (typeof vct !== "string" || !vctValues.includes(vct))
                continue;
        }
        return key;
    }
    return null;
}
/**
 * The credential's `secret_seed` from its stored metadata: the auxiliary
 * data v0.1 delivery whose path ends in `ssc` — the opening the issuer
 * delivered beside the credential (the same extraction the Kotlin and
 * WMP wallets' seed sources run; fails closed to null on any other
 * shape, so the presenter refuses rather than proves with garbage).
 */
export function secretSeedOf(metadata) {
    const entries = metadata?.auxiliary_data;
    if (!Array.isArray(entries))
        return null;
    const slots = entries.filter((entry) => {
        const path = entry.path;
        return Array.isArray(path) && path.length > 0 && path[path.length - 1] === "ssc";
    });
    if (slots.length !== 1)
        return null;
    const opening = slots[0].opening;
    if (typeof opening !== "string")
        return null;
    const seed = fromBase64Url(opening);
    return seed.length === 16 ? seed : null;
}
// ── The seam itself ─────────────────────────────────────────────────────
/**
 * The zkp presenter port: answers the engine's `vp` ask for `zkp_req`
 * queries. One instance per wallet; the wasm module and the circuits load
 * once (the artifact is fetched the moment the first presentation needs
 * it — a page that wants it warm can call {@link ZkpPresenterPort.ready}).
 */
export class ZkpPresenterPort {
    #options;
    #sign;
    #rawCredential;
    #credentials;
    #loaded = null;
    /** The match asks captured per flow — the presenter's inputs. */
    #context = new Map();
    constructor(options, seam) {
        this.#options = options;
        this.#sign = seam.sign;
        this.#rawCredential = seam.rawCredential;
        this.#credentials = seam.credentials;
    }
    /** The load attempts so far — a retry imports a cache-busted url (the
     *  module map keeps a failed import for the url permanently). */
    #loadAttempts = 0;
    /** Loads the wasm module and the circuits; null when the load fails —
     *  a FAILED IMPORT IS NOT A VERDICT: the next call retries with a
     *  fresh url (the module map caches the rejection for the exact url
     *  it happened on; a cache-busting query forces the browser to fetch
     *  again — without it, one transient blip on a phone's network
     *  poisoned the wallet instance for every later flow until a page
     *  reload: issue #146, found live at the realeyes demo).
     *  The failure is logged — a silent null is undiagnosable from the
     *  page, whose message area keeps claiming the proof was submitted. */
    ready() {
        this.#loaded ??= (async () => {
            const bust = this.#loadAttempts > 0 ? `?retry=${this.#loadAttempts}` : "";
            this.#loadAttempts += 1;
            try {
                const module = (await import(this.#options.wasmUrl + bust));
                await module.default();
                const provers = new module.ZkpProvers();
                const circuits = await fetch(this.#options.circuitsUrl);
                if (!circuits.ok)
                    throw new Error(`the circuits artifact answered ${circuits.status}`);
                provers.loadLongfellow(new Uint8Array(await circuits.arrayBuffer()));
                return { module, provers };
            }
            catch (error) {
                console.warn("[presenter] the proving assets failed to load (attempt " + this.#loadAttempts + ") — the flow refuses; the next call retries with a fresh url:", error);
                this.#loaded = null; // a later flow may retry — now genuinely able to
                return null;
            }
        })();
        return this.#loaded;
    }
    /** Captures the match ask (the query + the client metadata — the
     *  presenter's inputs) and, when the page has no `ui.match`, answers
     *  it: every DCQL query selects the first stored credential, with the
     *  claims the query names. Returns null when the page answered. */
    async match(flowId, params) {
        // The raw-JSON members arrive as Maps, NESTED ones included (see
        // fromEngineJson): the query objects inside credentials are Maps too.
        const dcql = asRecord(params.dcql_query);
        this.#context.set(flowId, {
            query: dcql ? JSON.stringify(dcql) : null,
            metadata: params.client_metadata ? JSON.stringify(asRecord(params.client_metadata) ?? params.client_metadata) : null,
        });
        const queries = (dcql?.credentials ?? [])
            .map((entry) => asRecord(entry) ?? {});
        if (queries.length === 0)
            return null;
        const stored = await this.#credentials();
        // Read each stored record once: the default picks PER QUERY, and a
        // query's filter reads each record's own shape — the {key}[] listing
        // alone does not carry it.
        const records = [];
        for (const entry of stored) {
            records.push({ key: entry.key, record: await this.#rawCredential(entry.key) });
        }
        // The default answers per query with the FIRST stored record the
        // query's own filter accepts (the seam's documented default): a
        // wallet that accumulates credentials still presents,
        // deterministically — first matching in storage order, never guessed
        // among non-matching ones (found live at the realeyes demo: with TWO
        // credentials held, the old exactly-one-stored refusal answered
        // every match empty — no_matching_credential — so an accumulating
        // wallet could not present at all). A page that wants the choice
        // puts `ui.match` on its wallet options and decides itself; a query
        // with no matching record stays unanswered — the engine's
        // required-query check answers the honest no_matching_credential.
        const selections = [];
        for (const query of queries) {
            const key = firstAccepted(query, records);
            if (!key)
                continue;
            selections.push({
                credential_query_id: typeof query.id === "string" ? query.id : "",
                credential_id: key,
                disclosed_claims: Array.isArray(query.claims)
                    ? query.claims
                        .map((claim) => claim.path)
                        .filter((path) => Array.isArray(path))
                        .map((path) => JSON.stringify(path))
                    : [],
            });
        }
        return { selections, handle: null };
    }
    /** The `vp` ask's answer: the vp_token of the zkp presentation, or the
     *  sign refusal when the chain cannot construct it. */
    async vp(flowId, params) {
        let loaded = await this.ready();
        if (!loaded) {
            // One load attempt must not kill the flow (issue #146): a phone's
            // network blip during the presenter's lazy load refused the
            // presentation and poisoned the instance until reload. One more
            // attempt — the retry imports a cache-busted url, so it can
            // actually succeed — before the honest refusal.
            loaded = await this.ready();
        }
        const selection = params.selections?.[0];
        const context = this.#context.get(flowId);
        if (!loaded || !selection || !context?.query) {
            return { refusal: { code: "SIGN_REFUSED" } };
        }
        // The presenter's `query` input is ONE credential query (§6.1 — the
        // entry the selection answers), never the whole DCQL root: the root
        // has no id/format of its own and the strict parse refuses it as
        // malformed. Find the selected entry by the selection's query id.
        let selectedQuery = null;
        try {
            const whole = context.query ? JSON.parse(context.query) : null;
            const entry = (whole?.credentials ?? []).find((q) => q.id === selection.credential_query_id);
            if (entry)
                selectedQuery = JSON.stringify(entry);
        }
        catch { /* the captured query unreadable: the refusal below */ }
        if (!selectedQuery)
            return { refusal: { code: "SIGN_REFUSED" } };
        const record = await this.#rawCredential(selection.credential_id);
        const credential = typeof record?.credential === "string" ? record.credential : null;
        const seed = secretSeedOf(record?.credential_metadata);
        if (!credential || !seed) {
            // The record's seed is the presentation's fuel: absent (an old
            // record stored before the Map fix, or a plain delivery), the
            // honest answer is the refusal.
            return { refusal: { code: "SIGN_REFUSED" } };
        }
        // The system: the request's own advertised circuits, else the option.
        let system = this.#options.system ?? "urn:circuits:longfellow:nym_auth:v1";
        try {
            const offered = (context.metadata ? JSON.parse(context.metadata) : null);
            const named = offered?.vp_formats_supported?.zkp_req?.system_id_values?.[0];
            if (typeof named === "string" && named)
                system = named;
        }
        catch { /* the metadata unreadable: the option's default stands */ }
        // The verifier id: ONLY the certificate-authenticated client_id the
        // engine verified (the x509_san_dns form the presenter parses) —
        // never the request's own `audience`. The audience is an
        // unauthenticated string the requesting party chooses; binding a
        // pseudonym proof's handover to it would let a hostile verifier name
        // itself as the subject of the proof. The engine passes the verified
        // facts whenever the authorization request carried a client_id (it
        // always does on a real request); their absence means the engine
        // could not verify the request, and the proof refuses.
        const verifierId = params.verified_request?.client_id;
        if (!verifierId) {
            this.#context.delete(flowId);
            return { refusal: { code: "SIGN_REFUSED" } };
        }
        const handover = await openId4VpHandover(verifierId, params.nonce, params.verifier_jwk_thumbprint, params.response_uri);
        try {
            const prepared = loaded.module.ZkpPresenter.prepare({
                system,
                query: selectedQuery,
                clientMetadata: context.metadata ?? "{}",
                credential,
                seed: Array.from(seed),
                handover: Array.from(handover),
                verifierIdForm: "x509_san_dns",
                verifierId,
            });
            const signature = await this.#sign(prepared.dataToSign());
            const job = prepared.job(new Uint8Array(signature));
            const output = loaded.provers.prove(job);
            const presentation = prepared.assemble(output);
            // The vp_token for the JSON response mode, built directly: the
            // assembled bytes (the rulebook v0.4's flat ZkpPresentation —
            // system_id, proof, issuer_key_set, proof_time, results) as a
            // base64url string per query id. The wasm's vpTokenJson still
            // validates the draft-0.1 shape (with proof_backend) and refuses
            // the rulebook's flat bytes; when the typed surface aligns to
            // v0.4, this can go back to vpTokenJson.
            const b64u = (bytes) => {
                let binary = "";
                for (const b of bytes)
                    binary += String.fromCharCode(b);
                return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
            };
            const vpToken = JSON.stringify({
                [selection.credential_query_id]: [b64u(presentation)],
            });
            this.#context.delete(flowId);
            return { vp_token: vpToken };
        }
        catch (thrown) {
            // The wasm's uniform refusal shape — the engine's ask gets the
            // allowlisted code, never the presenter's internals. The refusal's
            // code is logged (the wasm's own {error_code, kind, code} shape)
            // for the integrator's diagnostics.
            const refusal = thrown;
            this.#context.delete(flowId);
            return { refusal: { code: typeof refusal.code === "string" ? refusal.code : "SIGN_REFUSED" } };
        }
    }
}
