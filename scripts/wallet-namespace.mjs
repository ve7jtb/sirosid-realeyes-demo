// Protocol launches can create a new window without the original sessionStorage.
// Keep only the namespace pointer persistent; credential bytes stay in their
// existing wallet namespace. Recover older versions by newest receipt time.
export function activeWalletNamespace(store = localStorage, session = sessionStorage) {
  const valid = value => typeof value === 'string' && /^realeyes-(?:auto-[a-f0-9-]{36}|signed-auto|embedded-face-check)$/.test(value);
  const remembered = session.getItem('siros-active-wallet') || store.getItem('siros-active-wallet');
  if (valid(remembered)) {
    store.setItem('siros-active-wallet', remembered);
    return remembered;
  }
  let newest = -1, selected = 'realeyes-signed-auto';
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    const namespace = key?.split(':credential:')[0];
    if (!key?.includes(':credential:') || !valid(namespace)) continue;
    try {
      const record = JSON.parse(store.getItem(key));
      if (Number.isFinite(record.received_at_unix) && record.received_at_unix > newest) {
        newest = record.received_at_unix; selected = namespace;
      }
    } catch {}
  }
  store.setItem('siros-active-wallet', selected);
  session.setItem('siros-active-wallet', selected);
  return selected;
}
