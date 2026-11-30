// Integration candidate: call before routing/proxying in the mini-wallet
// Node server. This does not replace endpoint authentication or authorization.
export const IWA_ORIGIN = 'isolated-app://x6dzmwbb2ywnoq65m25obtu34mxyuk56434hqy5h5yeimjrxgoxqaaic';

const methods = new Set(['GET', 'HEAD', 'POST']);
const requestHeaders = new Set(['accept', 'authorization', 'content-type', 'dpop']);
const exposedHeaders = 'DPoP-Nonce, WWW-Authenticate, Location';

function vary(res, additions) {
  const existing = String(res.getHeader('Vary') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const tokens = new Map(existing.map(s => [s.toLowerCase(), s]));
  if (tokens.has('*')) return;
  for (const name of additions) tokens.set(name.toLowerCase(), name);
  res.setHeader('Vary', [...tokens.values()].join(', '));
}

export function isWalletApi(pathname) {
  return /^\/api\/(?:issuer|verifier)(?:\/|$)/.test(pathname)
    || pathname === '/api/mint'
    || pathname === '/api/verify/start'
    || /^\/api\/verify\/session\/[^/]+\/(?:status|complete)$/.test(pathname);
}

/** Returns true only when it completed a preflight response. */
export function handleIwaCors(req, res) {
  const pathname = new URL(req.url, 'https://mini-wallet.invalid').pathname;
  if (!isWalletApi(pathname)) return false;
  // Vary even for requests without Origin: a cached same-origin response must
  // not be reused for the IWA without the appropriate CORS headers.
  vary(res, ['Origin']);
  if (req.headers.origin !== IWA_ORIGIN) return false;

  const preflight = req.method === 'OPTIONS' && req.headers['access-control-request-method'];
  if (preflight) {
    vary(res, ['Access-Control-Request-Method', 'Access-Control-Request-Headers']);
    const requested = String(req.headers['access-control-request-headers'] ?? '')
      .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!methods.has(req.headers['access-control-request-method'])
        || requested.some(name => !requestHeaders.has(name))) {
      res.statusCode = 403;
      res.end();
      return true;
    }
    res.setHeader('Access-Control-Allow-Origin', IWA_ORIGIN);
    res.setHeader('Access-Control-Allow-Methods', [...methods].join(', '));
    res.setHeader('Access-Control-Allow-Headers', [...requestHeaders].join(', '));
    res.setHeader('Access-Control-Max-Age', '600');
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (methods.has(req.method)) {
    res.setHeader('Access-Control-Allow-Origin', IWA_ORIGIN);
    res.setHeader('Access-Control-Expose-Headers', exposedHeaders);
  }
  // No Allow-Credentials: the current IWA transport does not send cookies.
  // The normal handler retains status codes and authentication requirements.
  return false;
}
