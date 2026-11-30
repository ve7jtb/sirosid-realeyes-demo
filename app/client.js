// The realeyes example page — the PHONE WALLET beside the demo-web: the
// presenter's laptop shows the demo page, and this phone's ONE primary
// action scans its QR codes (the issuance offer, the verification
// request). The UI stays deliberately terminal-simple: the message area
// carries all flow state, the presence badge says whether a nym_auth
// credential is here — presence only, NEVER a claim or a value — and
// the page owns every decision (the consent answers true for the
// harness; a real page asks its person).
//
// The wallet is ONE instance at module scope: both legs (receive,
// present) share the engine, the storage and the presenter — the
// storage is this browser's localStorage, so the credential persists
// across reloads and the presence badge finds it at page load.

import { MiniWallet, LocalStorageWalletStorage, DemoAlwaysTrustedPlugin } from "/lib/index.js";
import init, { WasmEngine } from "/engine2/engine_adapter_wasm.js";

const out = document.getElementById("out");
const presence = document.getElementById("presence");

const log = (text) => {
  out.textContent = text;
  console.log("[flow]", text);
};

// ── The status row: the SIROS spinner + the current step ──────────────────
// The spinner is the SDK sample apps' (SirosSpinner.kt / wallet-frontend's
// Spinner.jsx): the gapped ring spins continuously — one clockwise
// rotation per second, never freezing on a long step — while the label
// beside it carries the flow's real status, from the wallet's progress
// events during issuance and presentation.
const statusRow = document.getElementById("status");
const statusLabel = document.getElementById("status-label");
const STEP_LINES = {
  parsing_request: "reading the request",
  request_parsed: "the request read",
  evaluating_verifier_trust: "checking the verifier's trust",
  trust_evaluated: "the verifier trusted",
  transaction_data_validated: "the transaction data checked",
  credential_selection: "selecting the credential",
  submitting_response: "submitting the proof",
};
const setStatus = (text) => {
  if (text == null) {
    statusRow.hidden = true;
    return;
  }
  statusLabel.textContent = text;
  statusRow.hidden = false;
};

/** The friendly failure line — the same shape both legs catch with. */
const failure = (e) =>
  `the flow stopped: ${e && e.data ? JSON.stringify(e).slice(0, 700) : (e && e.message ? e.message : JSON.stringify(e).slice(0, 700))}`;

// The issuer/verifier the QRs name. Every engine request (the offer,
// the metadata, the token, the credential, the request object, the
// JARM) crosses the page's fetch and lands on this harness's proxy —
// the browser cannot reach the origins directly (CORS).
const API_BASE = "https://sirosid-realeyes-mini-wallet.fly.dev";
const ISSUER = "https://sirosid-realeyes-siros-issuer.fly.dev";
const VERIFIER = "https://sirosid-realeyes-siros-verifier.fly.dev";
const pageFetch = async (request) => {
  const req = request;
  const headers = {};
  for (let i = 0; i + 1 < req.headers.length; i += 2) headers[req.headers[i]] = req.headers[i + 1];
  const rewritten = (u) => u.startsWith(ISSUER)
    ? "/api/issuer" + u.slice(ISSUER.length)
    : u.startsWith(VERIFIER) ? "/api/verifier" + u.slice(VERIFIER.length) : u;
  const target = rewritten(req.url);
  const url = target.startsWith("/api/") ? API_BASE + target : target;
  // The POST bodies stay the engine's bytes; the verifier's response
  // to the presentation (the JARM) posts to the response_uri inside
  // the signed request — the rewrite carries it through the proxy.
  const init = { method: req.method, headers };
  // The engine's port sends body: null on bodyless requests (the
  // fetch API refuses a body on GET/HEAD), and its bodies are BYTE
  // ARRAYS - fetch stringifies a bare array comma-joined, so the
  // bytes must cross as bytes.
  if (req.body != null && req.method !== "GET" && req.method !== "HEAD") {
    init.body = typeof req.body === "string" ? req.body : new Uint8Array(req.body);
  }
  let response;
  try {
    response = await fetch(url, init);
    console.log("[pageFetch]", req.method, url, "->", response.status, "| body type:", typeof req.body, "| rewritten:", req.url.slice(0, 60));
  } catch (fetchError) {
    console.warn("[pageFetch] THREW:", req.method, req.url.slice(0, 80), "|", String(fetchError));
    throw fetchError;
  }
  const flat = [];
  response.headers.forEach((value, name) => flat.push(name, value));
  // The port's body is BYTES (the engine's Vec<u8>), not text.
  const body = Array.from(new TextEncoder().encode(await response.text()));
  return { status: response.status, headers: flat, body };
};

// The ONE wallet — the wasm engine behind the localStorage storage,
// every UI decision delegated to this page.
const wallet = new MiniWallet({
  // The storage: this browser's localStorage — unencrypted for now; a
  // passkey migrates it later without losing anything.
  storage: new LocalStorageWalletStorage("realeyes-example"),
  fetch: pageFetch,
  // The trust layer — the DEMO SHIM for the INITIAL issuance
  // (DemoAlwaysTrustedPlugin — the demo shim names itself; a real
  // deployment brings the authzen client or the backend's PDP-proxy). The backend
  // configuration flips this to gdc's PDP-proxy the moment
  // go-wallet-backend#566's pre-registration tenant token ships
  // (the slot is wired below); post-adopt the session's token
  // carries the evaluations either way.
  pdp: new DemoAlwaysTrustedPlugin(),
  // ALL UI delegated: the consent is this page's answer (the harness
  // says yes; a real page asks).
  ui: { consent: async (p) => { console.log("[consent]", JSON.stringify(p).slice(0, 200)); return { consented: true }; } },
  // The zkp presenter: the browser proving wasm + the circuits the
  // page serves. The CONSENT above stays this page's; the vp ask (the
  // construction) is the library's default over the seam.
  presenter: {
    wasmUrl: "/presenter/siros_zkp_req_wasm.js",
    circuitsUrl: "/circuits/mdoc-circuits.zst",
  },
  wasmUrl: "/engine2/engine_adapter_wasm_bg.wasm",
  // The engine module, loaded the page's way (a URL import here; a
  // bundler resolves the package name in a real app).
  engine: { init, WasmEngine },
  onEvent: (e) => {
    if (e.type === "progress") {
      log(`… ${e.step}`);
      setStatus(STEP_LINES[e.step] ?? String(e.step).replace(/_/g, " "));
    }
  },
});

// ── The presence badge: presence only, never a value ──────────────────────
// Checked at page load (the localStorage wallet persists) and refreshed
// after every receive and present — the badge says a nym_auth credential
// is HERE, nothing about its contents.
// The credential's display metadata — parsed by the LIBRARY's module (the
// SDK's card logic, landed in siros-wallet-core #154): parseCredentialMetadata
// reads the VCTM/MDDL document this deployment serves at
// /catalog/nym_auth.mdoc.json, cardLabels decides the two text slots, and
// the color contract (parseColor/contrastRatio/contrastingTextColor)
// applies the catalog's colors only when they clear the 3:1 floor.
const {
  parseCredentialMetadata,
  cardLabels,
  parseColor,
  contrastRatio,
  contrastingTextColor,
  MIN_READABLE_CONTRAST_RATIO,
  typeTintColor,
} = await import("/lib/index.js");

const CREDENTIAL_FORMAT = "mso_mdoc";
const loadCredentialMetadata = async () => {
  try {
    const doc = await fetch("/catalog/nym_auth.mdoc.json").then((r) => r.json());
    const parsed = parseCredentialMetadata(doc, { format: CREDENTIAL_FORMAT });
    if (parsed) return parsed;
  } catch { /* the defaults below */ }
  return { format: CREDENTIAL_FORMAT };
};
const credentialMetadata = loadCredentialMetadata();

const passkeyButton = document.getElementById("adopt");

const rgbToCss = (c) => `rgb(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)})`;

const refreshPresence = async () => {
  const label = document.getElementById("presence-label");
  const name = document.getElementById("presence-name");
  const badge = document.getElementById("presence-badge");
  try {
    const list = await wallet.credentials();
    const on = list.length > 0;
    presence.classList.toggle("on", on);
    // The held card's dressing — the SDK's flat card, through the library:
    // the background from the metadata (else the type-derived tint), the
    // text color only when the declared pair clears the 3:1 floor (else
    // the computed contrast); the two text slots from cardLabels — the
    // title at the bottom edge, the type badge beneath it.
    if (on) {
      const md = await credentialMetadata;
      const bg = parseColor(md.backgroundColor) ?? typeTintColor(md.typeIdentifier, false) ?? null;
      const declaredFg = parseColor(md.textColor);
      const fg = declaredFg && bg && contrastRatio(declaredFg, bg) >= MIN_READABLE_CONTRAST_RATIO
        ? declaredFg
        : bg ? contrastingTextColor(bg) : null;
      if (bg) {
        presence.style.background = rgbToCss(bg);
        presence.style.borderColor = "transparent";
        if (fg) presence.style.color = rgbToCss(fg);
      }
      const slots = cardLabels({ name: md.name, format: md.format, typeIdentifier: md.typeIdentifier });
      name.textContent = slots.title;
      name.hidden = false;
      badge.textContent = slots.typeBadge ?? "";
      badge.hidden = slots.typeBadge == null;
    } else {
      name.hidden = true;
      badge.hidden = true;
      presence.style.background = "";
      presence.style.color = "";
      presence.style.borderColor = "";
    }
    // The empty state's label: shown only when no credential is held.
    label.hidden = on;
    if (!on) label.textContent = "no credential yet";
    // The bar's Save button: the standing save affordance whenever a
    // credential is held (the issuing-time modal is gone; the bar is the
    // passkey's only door).
    passkeyButton.hidden = !on;
  } catch (e) {
    presence.classList.remove("on");
    label.hidden = false;
    label.textContent = "credential check failed";
    console.warn("[presence]", e);
  }
};
refreshPresence();

// The pill's ✕: reset — the stored credential (and the engine's flow
// stashes) go, the badge flips to "no credential yet", and the demo can
// start over: a fresh receive mints a fresh credential.
document.getElementById("presence-remove")?.addEventListener("click", () => {
  const keys = Object.keys(localStorage).filter((k) => k.includes(":credential:") || k.includes(":stash:"));
  const hadCredential = keys.some((k) => k.includes(":credential:"));
  for (const k of keys) localStorage.removeItem(k);
  refreshPresence();
  log(hadCredential
    ? "the nym_auth credential removed — the wallet is reset; receive a fresh one any time."
    : "no credential was stored; nothing to remove.");
});

// ── The receive leg: the offer into the page's wallet ────────────────────
// The cross-device path (a scanned offer) and the page's own mint land
// here alike. NO credential display: the flow's result validates the
// record exists, the badge carries the presence, and nothing else
// renders — never a claim, never a value.
const receiveLeg = async (offerUri) => {
  setStatus("receiving the credential");
  try {
  log("receiving into the mini-wallet…");
  const result = await wallet.receiveCredential(offerUri);
  const list = await wallet.credentials();
  if (!list.length) throw new Error(`the flow completed with no credential: ${JSON.stringify(result).slice(0, 300)}`);
  await refreshPresence();
  log("the credential received — stored in this browser.");
  setStatus(null); // the receive's job is done
  await refreshPresence();
  log("the credential received — stored in this browser. Save it with a passkey any time (the bar below).");
  } finally {
    setStatus(null); // the safety net: no spinner outlives the flow
  }
};

// ── The present leg, scanned: the laptop's verification QR ───────────────
// The demo-web minted the session ON THE LAPTOP — its page shows the
// verdict, so this phone only presents. The engine fetches the request
// object through the page's proxy (the QR's request_uri), proves over
// 18 zero-knowledge, and posts the JARM through the same proxy.
const presentScanned = async (authorizationRequest) => {
  setStatus("building the zero-knowledge proof");
  try {
  log("presenting — the engine fetches the request the laptop minted, the wasm proves…");
  await wallet.present(authorizationRequest);
  await refreshPresence();
  log("the proof submitted — the verdict shows on the demo screen.");
  } finally {
    setStatus(null);
  }
};

// ── The present leg, self-contained: the page's own proof leg ─────────────
// The no-second-screen path's proof half: the page mints the verifier's
// request through its own /api/verify/start (the catalog's preset dcql,
// never a reconstruction), presents it, and polls its own session for
// the verdict.
const presentSelf = async () => {
  setStatus("minting the verifier's request");
  try {
  log("minting the verifier's request (the page's own proof leg)…");
  const minted = await fetch(API_BASE + "/api/verify/start", { method: "POST" }).then((r) => r.json());
  if (!minted.authorization_request) throw new Error(`the mint gave no request: ${JSON.stringify(minted).slice(0, 200)}`);
  log("presenting — the engine fetches the request, the wasm proves…");
  await wallet.present(minted.authorization_request);
  log("the proof submitted; awaiting the verifier's verdict…");
  for (let i = 0; i < 60; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const status = await fetch(`${API_BASE}/api/verify/session/${encodeURIComponent(minted.session_id)}/status`).then((r) => r.json());
    if (status.status === "done") {
      const result = await fetch(`${API_BASE}/api/verify/session/${encodeURIComponent(minted.session_id)}/complete`);
      const type = result.headers.get("content-type") || "";
      if (type.includes("application/json")) {
        const r = await result.json();
        // The display labels lead with account recovery — the wire's function
        // names (and the config's technical name) never surface.
        const FN_LABELS = { pseudonym: "account recovery — the pseudonym", age_check: "over 18" };
        const rows = (r.predicates ?? []).map((p) => `  ${FN_LABELS[p.fn_id] ?? p.fn_id}: ${typeof p.result === "boolean" ? String(p.result) : String(p.result).slice(0, 24) + "…"}`).join("\n");
        log(`VERIFIED — the zero-knowledge answer:\n${rows}\nproof system: ${r.proof_system ?? "?"}`);
      } else {
        log("VERIFIED — the verifier's own result page (see the relay).");
      }
      await refreshPresence();
      return;
    }
    if (["failed", "expired", "unknown"].includes(status.status)) {
      log(`the presentation ${status.status}${status.description ? `: ${status.description}` : ""}.`);
      return;
    }
  }
  log("the verifier did not answer in time.");
  } finally {
    setStatus(null);
  }
};

// ── The no-second-screen flow: the page's own demo, no laptop needed ──────
// Today's self-contained arc, whole: the integrator mint, the receive,
// then the page's own verify/start + present + poll.
// ── The passkey arc: the modal's go or the button — the user's action ──────
// Either entry runs the same arc, and nothing else ever does: the ceremony
// is a POPUP on the wallet-frontend's origin (the relying-party ID is the
// frontend's own — a passkey already in the backend LOGS IN to the existing
// wallet account; a user without one registers there), and the records move
// waits for the common private-data library (no new formats). The modal
// stays as the offer after receiving; the button offers it later.
const WALLET_FRONTEND = "https://sirosid-gdc-wallet-frontend.fly.dev";

const offerPasskey = async () => {
  const held = await wallet.credentials();
  if (!held.length) {
    log("no credential to secure yet — receive one first; the passkey then protects it.");
    return null;
  }
  // The modal (this page's renderer; the library ships no UI): its go-tap
  // is the user's explicit action — the only thing that ever opens the
  // ceremony. The decline — its "Not now" or the backdrop — keeps the
  // credential in the page's wallet.
  const modal = (await import("/adopt-modal.mjs")).renderAdoptModal();
  const consent = await modal.ask({ credentials: held, backend: WALLET_FRONTEND });
  if (!consent) {
    modal.close();
    log("the passkey offer declined — the credential stays in the page's wallet; the bar's Save keeps the offer open.");
    await refreshPresence();
    return null;
  }
  await refreshPresence();
  // The ceremony: the POPUP on the wallet-frontend's origin, where the
  // relying-party ID is the frontend's own — a passkey already in the
  // backend LOGS IN to the existing wallet account; a user without one
  // registers there. The popup's own UI carries the flow from here (the
  // modal's consent was its job).
  modal.close();
  window.open(`${WALLET_FRONTEND}/login`, "siros-passkey", "popup,width=420,height=680");
  log("the passkey ceremony opened in the popup — the wallet-frontend's origin, so the relying-party ID is the frontend's own: an existing passkey logs in to the existing wallet account, a new one registers there.\nThe records move into the account when the common private-data library defines the shared format — no new formats until then.");
  return "offered";
};
document.getElementById("adopt")?.addEventListener("click", offerPasskey);

const selfContained = async () => {
  try {
    log("minting the offer through the page's issuer flow (the integrator mint)…");
    const minted = await fetch(API_BASE + "/api/mint", { method: "POST" }).then((r) => r.json());
    if (!minted.offer_uri) throw new Error(`the mint gave no offer: ${JSON.stringify(minted).slice(0, 200)}`);
    log(`the offer: ${minted.offer_uri.slice(0, 60)}…`);
    await receiveLeg(minted.offer_uri);
    await presentSelf();
  } catch (e) {
    log(failure(e));
  }
};

// ── The scheme routing: what the scan hands the page ──────────────────────
// demo-web's issuance card renders an openid-credential-offer://
// wallet_redirect (the offer rides credential_offer_uri); its
// verification card renders openid4vp:// (client_id + request_uri).
// Anything else is not this demo's QR.
const routeUri = async (text) => {
  try {
    const value = String(text ?? "").trim();
    const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value)?.[1]?.toLowerCase() ?? "";
    if (scheme === "openid-credential-offer") {
      // The offer rides the credential_offer_uri query member — the
      // wallet's receive path takes it verbatim.
      const query = value.slice(value.indexOf("?") + 1);
      const offer = new URLSearchParams(query).get("credential_offer_uri");
      if (!offer || !/^https?:/i.test(offer)) {
        log(`that QR is an offer but carries no credential_offer_uri — not a demo QR? (got ${value.slice(0, 60)}…)`);
        return;
      }
      log(`a credential offer — receiving ${offer.slice(0, 48)}…`);
      await receiveLeg(offer);
      return;
    }
    if (scheme === "openid4vp") {
      // The whole URI is the authorization request (client_id +
      // request_uri): the wallet's present path fetches and verifies it.
      // Two honest pre-checks, so a doomed flow never reports a vague
      // 'invalid response' from the verifier:
      const requestUri = decodeURIComponent(/request_uri=([^&]+)/.exec(value)?.[1] ?? "");
      if (requestUri && !requestUri.startsWith(VERIFIER)) {
        // 1. a foreign verifier's QR: this wallet proxies THIS verifier's
        //    origin (the browser cannot cross-origin it) and pins ITS
        //    circuits — another verifier needs its own wallet wiring.
        let origin = "that verifier";
        try { origin = new URL(requestUri).origin; } catch { /* the unreadable URI falls through */ }
        log(`that QR is from ${origin} — this demo wallet is wired for the realeyes verifier (${VERIFIER}): it proxies that origin and pins its circuits. Answering another verifier needs that environment's own wallet (the gdc wallet-frontend for the gdc verifier).`);
        return;
      }
      const held = await wallet.credentials();
      if (!held.length) {
        // 2. no credential held: the flow would answer access_denied and
        //    the verifier would call it 'invalid response' — say the truth.
        log("no credential in this wallet yet — receive one first (the 'no QR at hand' link below, or the demo page's offer QR); this request then answers with the zero-knowledge proof.");
        return;
      }
      {
        // 3. a credential whose seed (the ssc opening) the presenter cannot
        //    read — a record stored before the wallet's current storage
        //    shape: the presenter honestly refuses it and the verifier
        //    calls the outcome 'invalid response'. The library's own
        //    reader decides, and the card's ✕ is the way out.
        const { secretSeedOf } = await import("/lib/presenter.js");
        const readable = await Promise.all(held.map((c) =>
          wallet.rawCredential(c.key).then((r) => secretSeedOf(r?.credential_metadata) != null)));
        if (!readable.some(Boolean)) {
          log("the stored credential predates the wallet's current storage shape — its proving seed can no longer be read.\nTap the card's ✕ to reset, then receive a fresh one (the 'no QR at hand' link, or the demo page's offer QR); this request then answers with the zero-knowledge proof.");
          return;
        }
      }
      log(`a verification request — building your account-recovery proof…`);
      await presentScanned(value);
      return;
    }
    log(`not a demo QR — this wallet scans the demo's offer and verification codes (got "${value.slice(0, 40)}…").`);
  } catch (e) {
    log(failure(e));
  }
};

// ── The ONE button: the scan modal ────────────────────────────────────────
// The wallet's iconic action. The modal (this example's own, mirroring
// adopt-modal.mjs's pattern — the library ships no UI) owns the camera,
// the paste fallback and the no-second-screen link; decoded and pasted
// text hands to routeUri, the mint link to selfContained.
document.getElementById("scan").addEventListener("click", async () => {
  const { renderScanModal } = await import("/scan-modal.mjs");
  renderScanModal({ onUri: routeUri, onSelfMint: selfContained });
});