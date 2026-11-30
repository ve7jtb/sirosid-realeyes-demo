export const FACE_ORIGIN = 'https://sirosid-realeyes-demo-web.fly.dev';
export const VERIFIER_ORIGIN = 'https://sirosid-realeyes-siros-verifier.fly.dev';
export const ISSUER_ORIGIN = 'https://sirosid-realeyes-siros-issuer.fly.dev';

function exactUrl(value, origin, path) {
  const url = new URL(value);
  if (url.origin !== origin || url.username || url.password || url.search || url.hash || !path.test(url.pathname)) {
    throw new Error('Unexpected handoff destination');
  }
  return url.href;
}
export function offerHandoff(value) {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid offer');
  let raw = value;
  if (raw.startsWith('openid-credential-offer:')) {
    const parsed = new URL(raw);
    if (parsed.searchParams.size !== 1 || !parsed.searchParams.has('credential_offer_uri')) throw new Error('Invalid offer');
    raw = parsed.searchParams.get('credential_offer_uri');
  }
  const url = exactUrl(raw, ISSUER_ORIGIN, /^\/credential-offer\/[A-Za-z0-9_-]+$/);
  return 'openid-credential-offer://?credential_offer_uri=' + encodeURIComponent(url);
}
export function proofHandoff(value) {
  if (typeof value !== 'string' || value.length > 8192) throw new Error('Invalid request');
  const url = new URL(value);
  if (url.protocol !== 'openid4vp:' || url.hostname !== 'cb' || url.username || url.password || url.hash || !['','/'].includes(url.pathname)) throw new Error('Invalid request');
  const allowed = ['client_id', 'request_uri', 'request_uri_method'];
  if (url.searchParams.size !== 3 || allowed.some(k => url.searchParams.getAll(k).length !== 1)) throw new Error('Unexpected request parameters');
  if (url.searchParams.get('client_id') !== 'x509_san_dns:sirosid-realeyes-siros-verifier.fly.dev' || url.searchParams.get('request_uri_method') !== 'get') throw new Error('Unexpected verifier');
  exactUrl(url.searchParams.get('request_uri'), VERIFIER_ORIGIN, /^\/vp\/request\/[A-Za-z0-9_-]+$/);
  return url.href;
}

export function protocolRequest(value) {
  if (typeof value !== 'string' || value.length > 8192) throw Error('Invalid protocol request');
  if (!/^(haip|web\+siroswallet):\/\/cb\?/.test(value)) throw Error('Unsupported launch protocol');
  return proofHandoff(value.replace(/^[^:]+:/, 'openid4vp:'));
}

// Mark before execution: a timed-out receive may already have spent its offer.
// Never retry or submit a second presentation automatically after ambiguity.
export function oncePerUri(action) {
  const attempted = new Set();
  return async uri => {
    if (attempted.has(uri)) return false;
    attempted.add(uri);
    await action(uri);
    return true;
  };
}
