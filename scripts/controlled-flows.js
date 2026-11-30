import { receiveLeg, presentScanned } from '/client.js';
import jsQR from '/jsqr.mjs';
import { FACE_ORIGIN, VERIFIER_ORIGIN, offerHandoff, proofHandoff, oncePerUri } from '/handoff-policy.mjs';

const section = document.createElement('section');
section.setAttribute('aria-label', 'Automatic face check and age proof');
section.style.cssText = 'margin:20px 0;padding:16px;border:1px solid #d8dee8;border-radius:12px;background:white';
const heading = document.createElement('h2');
heading.textContent = 'Face check and age proof';
const description = document.createElement('p');
description.textContent = 'Complete the camera check, then this wallet automatically imports your credential and proves over 18 to the SIROS verifier. The proof also includes a verifier-specific pseudonym. No copying or pasting is needed.';
const status = document.createElement('p');
status.setAttribute('role', 'status');
const controls = document.createElement('div');
controls.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap';
const host = document.createElement('div');
let frame, timer, busy = false, halted = false;
let expiresAt = 0;
let importedThisRun = false;
function button(text, action) {
  const el = document.createElement('button');
  el.type = 'button'; el.textContent = text;
  el.style.cssText = 'font:inherit;padding:10px 14px;border:1px solid #aab5c5;border-radius:8px;background:white;cursor:pointer';
  el.addEventListener('click', action);
  controls.append(el);
  return el;
}
const start = button('Face check and prove over 18', () => {
  // A fresh namespace ensures the resulting proof uses THIS face check.
  // Existing credentials are preserved. The pending marker is consumed once.
  sessionStorage.setItem('siros-active-wallet', 'realeyes-auto-' + crypto.randomUUID());
  localStorage.setItem('siros-active-wallet', sessionStorage.getItem('siros-active-wallet'));
  sessionStorage.setItem('siros-start-face', '1');
  location.reload();
});
const verify = button('Prove over 18 with stored credential', () => show('verifier'));
button('Stop automatic handoff', () => {
  halted = true; clearTimeout(timer);
  status.textContent = busy ? 'Stopping after the current wallet operation finishes.' : 'Automatic handoff stopped.';
});
section.append(heading, description, controls, status, host);
document.getElementById('presence').after(section);

// These scripts run in the guest's isolated world. They read only the QR or
// request UI, not camera frames, SDK state, tokens, cookies, or page globals.
const faceRead = `(() => {
  if (location.origin !== ${JSON.stringify(FACE_ORIGIN)} || location.pathname !== '/verifeye') return {wrongOrigin:true};
  const root = document.querySelector('#issuance-flow .qr-code');
  if (!root) return {};
  const image = root.querySelector('img:not(.qr-logo)');
  if (image?.src.startsWith('data:image/')) return {qr:image.src};
  const svg = root.querySelector('svg');
  return svg ? {svg:svg.outerHTML} : {};
})()`;
const verifierRead = `(() => {
  if (location.origin !== ${JSON.stringify(VERIFIER_ORIGIN)}) return {wrongOrigin:true};
  if (location.pathname === '/vp/complete') {
    const accepted = Array.from(document.querySelectorAll('h1,h2')).some(e=>e.textContent.trim()==='Credential verified');
    const age = Array.from(document.querySelectorAll('dt')).find(e=>e.textContent.trim()==='ageOver');
    return {complete:true,accepted,ageOver:age?.nextElementSibling?.textContent.trim()==='true'};
  }
  if (location.pathname !== '/') return {wrongOrigin:true};
  const link = document.querySelector('a[href^="openid4vp:"]');
  if (link) return {request:link.href};
  const select = document.querySelector('select[name="preset"]');
  if (!select) return {};
  const option = Array.from(select.options).find(o=>o.textContent==='Pseudonym + over 18 (zero-knowledge)');
  if (!option) return {unsupported:true};
  if (document.documentElement.dataset.sirosAutoRequest) return {};
  select.value = option.value;
  select.dispatchEvent(new Event('change',{bubbles:true}));
  // Fail closed if the hosted preset changes to disclose additional claims.
  const dcql = JSON.parse(document.querySelector('textarea').value);
  const creds = dcql.credentials;
  const req = creds?.[0]?._req;
  if (creds?.length !== 1 || creds[0].format !== 'zkp_req' || creds[0].claims?.length || req?.length !== 2 ||
      req[0].fn_id !== 'pseudonym' || req[1].fn_id !== 'age_check' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(req[1].params?.le)) return {unsupported:true};
  const qr = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='QR code');
  if (!qr) return {unsupported:true};
  document.documentElement.dataset.sirosAutoRequest='started';
  qr.click();
  return {started:true};
})()`;

async function decodeQr(data) {
  const src = data.qr || (data.svg && 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data.svg));
  if (!src || src.length > 1000000 || !/^data:image\/(svg\+xml|png|jpeg)[;,]/.test(src)) throw new Error('Unsupported offer QR');
  const img = new Image();
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('QR image timed out')), 10000);
    img.onload = () => { clearTimeout(timeout); resolve(); };
    img.onerror = () => { clearTimeout(timeout); reject(Error('QR image unavailable')); };
    img.src = src;
  });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 768;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 768, 768);
  ctx.drawImage(img, 0, 0, 768, 768);
  const decoded = jsQR(ctx.getImageData(0, 0, 768, 768).data, 768, 768);
  if (!decoded) throw new Error('Offer QR could not be read');
  return offerHandoff(decoded.data);
}
const receiveOnce = oncePerUri(async uri => {
  status.textContent = 'Importing your face-check credential…';
  await receiveLeg(uri);
  importedThisRun = true;
  status.textContent = 'Credential imported. Preparing the over-18 proof…';
});
const presentOnce = oncePerUri(async uri => {
  status.textContent = 'Generating and submitting the over-18 proof…';
  await presentScanned(uri);
  status.textContent = 'Proof submitted. Waiting for the verifier…';
});

function show(kind) {
  clearTimeout(timer);
  halted = false;
  expiresAt = Date.now() + 15 * 60 * 1000;
  frame = document.createElement('controlledframe');
  if (typeof frame.executeScript !== 'function') {
    status.textContent = 'Automatic handoff requires the updated IWA with Controlled Frame permission. The manual mode remains available.';
    return;
  }
  frame.setAttribute('partition', 'siros-' + crypto.randomUUID());
  frame.setAttribute('aria-label', kind === 'face' ? 'Realeyes face check' : 'SIROS age proof verifier');
  frame.style.cssText = 'display:block;width:100%;height:650px;border:1px solid #d8dee8;margin-top:16px';
  frame.addEventListener('permissionrequest', event => {
    let camera = false;
    try { camera = kind === 'face' && event.permission === 'media' && new URL(event.request.url).origin === FACE_ORIGIN; } catch {}
    if (camera) event.request.allow();
    else if (event.request?.deny) event.request.deny();
    else event.request?.cancel();
  });
  const current = frame;
  frame.addEventListener('contentload', () => {
    clearTimeout(timer);
    timer = setTimeout(() => poll(current, kind), 300);
  });
  frame.src = kind === 'face' ? FACE_ORIGIN + '/verifeye' : VERIFIER_ORIGIN + '/';
  host.replaceChildren(frame);
  status.textContent = kind === 'face' ? 'Complete the Realeyes camera check below. Import and proof will follow automatically.' : 'Preparing the SIROS over-18 request…';
}
async function poll(current, kind) {
  if (current !== frame || halted) return;
  if (Date.now() > expiresAt) { halted = true; status.textContent = 'Automatic handoff timed out. Start a new flow to try again.'; return; }
  if (busy) { timer = setTimeout(() => poll(current, kind), 1000); return; }
  busy = true; start.disabled = verify.disabled = true;
  try {
    const results = await current.executeScript({ code: kind === 'face' ? faceRead : verifierRead });
    const data = results?.[0] || {};
    if (data.wrongOrigin || data.unsupported) throw new Error('Unexpected embedded page');
    if (!halted && kind === 'face' && (data.qr || data.svg)) {
      const uri = await decodeQr(data);
      if (!halted && await receiveOnce(uri) && !halted) { show('verifier'); return; }
    }
    if (!halted && data.request) await presentOnce(proofHandoff(data.request));
    if (data.complete) {
      halted = true;
      status.textContent = data.accepted && data.ageOver
        ? (importedThisRun ? 'Verified — over 18. Credential import and proof completed automatically in this app.' : 'Verified — over 18. Proof completed automatically using your stored credential.')
        : 'The verifier did not confirm an over-18 result. See its response below.';
    }
  } catch {
    halted = true;
    // Do not expose URLs, offer handles, or proof data in logs/errors.
    status.textContent = 'Automatic handoff stopped because a step failed or the hosted page changed. No automatic retry was made. Check the wallet status below.';
  } finally {
    busy = false; start.disabled = verify.disabled = false;
    if (!halted && current === frame) timer = setTimeout(() => poll(current, kind), 1000);
  }
}
if (sessionStorage.getItem('siros-start-face') === '1') {
  sessionStorage.removeItem('siros-start-face');
  show('face');
} else {
  status.textContent = 'Ready. Start a fresh face check, or prove over 18 with the credential already in this wallet.';
}
