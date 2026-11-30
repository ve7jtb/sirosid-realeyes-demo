"""Snapshot public wallet modules and their statically named dependencies."""
import hashlib, json, pathlib, re, urllib.request, urllib.parse

BASE = 'https://sirosid-realeyes-mini-wallet.fly.dev'
ROOT = pathlib.Path(__file__).resolve().parents[1] / 'upstream'
queue = ['/index.html', '/client.js?v=p5', '/lib/index.js',
         '/engine2/engine_adapter_wasm.js', '/engine2/engine_adapter_wasm_bg.wasm',
         '/presenter/siros_zkp_req_wasm.js', '/presenter/siros_zkp_req_wasm_bg.wasm',
         '/circuits/mdoc-circuits.zst', '/catalog/nym_auth.mdoc.json',
         '/scan-modal.mjs', '/adopt-modal.mjs']
seen = set()
records = []
while queue:
    path = queue.pop(0)
    if path in seen: continue
    seen.add(path)
    url = BASE + ('/' if path == '/index.html' else path)
    print('Fetching', path, flush=True)
    with urllib.request.urlopen(url, timeout=120) as response:
        data = response.read()
    dest = ROOT / urllib.parse.urlparse(path).path.lstrip('/')
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    records.append({'url': url, 'path': str(dest.relative_to(ROOT)), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    print(path, len(data), flush=True)
    if dest.suffix in ('.js', '.mjs'):
        source = data.decode()
        for match in re.finditer(r'''["']((?:\./|\.\./|/)[^"'\s]+\.(?:js|mjs|wasm))["']''', source):
            # wasm-bindgen import-table labels are not external JS files.
            if match[1].endswith('_bg.js'): continue
            dependency = urllib.parse.urljoin(BASE + path, match[1])
            if dependency.startswith(BASE + '/'):
                queue.append(dependency[len(BASE):])
qr_url = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm'
with urllib.request.urlopen(qr_url, timeout=60) as response:
    data = response.read()
ROOT.joinpath('jsqr.mjs').write_bytes(data)
records.append({'url': qr_url, 'path': 'jsqr.mjs', 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
ROOT.joinpath('sources.json').write_text(json.dumps(records, indent=2) + '\n')
