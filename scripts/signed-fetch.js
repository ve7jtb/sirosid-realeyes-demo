// Pair at runtime: distributable bundles must never contain a relay secret.
function pairingToken() {
  let token = sessionStorage.getItem('siros-relay-token');
  if (!token) {
    token = window.prompt('Enter the pairing code from your local SIROS relay. It stays in this app session.');
    if (!token || !/^[a-f0-9]{64}$/.test(token.trim())) throw Error('A valid local relay pairing code is required');
    token = token.trim();
    sessionStorage.setItem('siros-relay-token', token);
  }
  return token;
}
export async function localFetch(resource, options = {}) {
  if (typeof resource !== 'string' || !resource.startsWith('/api/')) return fetch(resource, options);
  const token = pairingToken();
  const socket = new TCPSocket('127.0.0.1', 4319);
  socket.closed.catch(() => {});
  let reader, writer, timeout;
  try {
    return await Promise.race([
      new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('Local relay timed out')), 125000); }),
      (async () => {
        const { readable, writable } = await socket.opened;
        reader = readable.getReader(); writer = writable.getWriter();
        const body = options.body == null ? null : Array.from(new Uint8Array(await new Response(options.body).arrayBuffer()));
        const message = JSON.stringify({ token, path: resource, method: options.method || 'GET', headers: Object.fromEntries(new Headers(options.headers)), body });
        if (message.length > 64 * 1024 * 1024) throw Error('Relay request too large');
        await writer.write(new TextEncoder().encode(message + '\n'));
        const decoder = new TextDecoder(); let response = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) throw Error('Local relay closed before responding');
          response += decoder.decode(value, { stream: true });
          if (response.length > 64 * 1024 * 1024) throw Error('Relay response too large');
          if (response.includes('\n')) break;
        }
        const answer = JSON.parse(response.slice(0, response.indexOf('\n')));
        if (answer.error) {
          if (answer.error === 'Invalid relay token') sessionStorage.removeItem('siros-relay-token');
          throw Error(answer.error);
        }
        return new Response([204,205,304].includes(answer.status) ? null : new Uint8Array(answer.body), { status: answer.status, headers: answer.headers });
      })()
    ]);
  } finally {
    clearTimeout(timeout);
    await reader?.cancel().catch(() => {});
    await writer?.abort().catch(() => {});
    reader?.releaseLock(); writer?.releaseLock();
    await socket.close().catch(() => {});
  }
}
