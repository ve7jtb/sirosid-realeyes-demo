import { routeUri } from '/client.js';

const FACE_ORIGIN = 'https://sirosid-realeyes-demo-web.fly.dev';
const VERIFIER_ORIGIN = 'https://sirosid-realeyes-siros-verifier.fly.dev';
const section = document.createElement('section');
section.setAttribute('aria-label', 'Face check and age verification');
section.style.cssText = 'margin:20px 0 32px;padding:16px;border:1px solid #d8dee8;border-radius:12px;background:white';
const heading = document.createElement('h2');
heading.textContent = 'Face check and age proof';
heading.style.fontSize = '1.1rem';
const description = document.createElement('p');
description.textContent = 'Complete the Realeyes check here, then copy its offer into the field below. Verify age opens the verifier in this window; select “Pseudonym + over 18” and paste its request below.';
const controls = document.createElement('div');
controls.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap';
const frames = new Map();
const frameHost = document.createElement('div');
const makeButton = (text, action) => {
  const button = document.createElement('button');
  button.type = 'button'; button.textContent = text;
  button.style.cssText = 'font:inherit;padding:10px 14px;border:1px solid #aab5c5;border-radius:8px;background:#fff;color:#1c4587;cursor:pointer';
  button.addEventListener('click', action);
  return button;
};
function showFrame(kind) {
  for (const frame of frames.values()) frame.hidden = true;
  let frame = frames.get(kind);
  if (!frame) {
    frame = document.createElement('iframe');
    frame.credentialless = true;
    frame.title = kind === 'face' ? 'Realeyes face check' : 'SIROS age proof verifier';
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('allow', kind === 'face'
      ? `camera ${FACE_ORIGIN}; clipboard-write ${FACE_ORIGIN}`
      : `clipboard-write ${VERIFIER_ORIGIN}`);
    frame.src = kind === 'face' ? FACE_ORIGIN + '/verifeye' : VERIFIER_ORIGIN + '/';
    frame.style.cssText = 'display:block;width:100%;height:650px;border:1px solid #d8dee8;border-radius:10px;margin-top:16px;background:#f3f5f8';
    // Explicitly override display:block when hidden.
    const observer = new MutationObserver(() => { frame.style.display = frame.hidden ? 'none' : 'block'; });
    observer.observe(frame, { attributes: true, attributeFilter: ['hidden'] });
    frames.set(kind, frame); frameHost.append(frame);
  }
  frame.hidden = false;
}
controls.append(makeButton('Face check', () => showFrame('face')),
  makeButton('Verify age', () => showFrame('verifier')),
  makeButton('Hide panel', () => { for (const frame of frames.values()) frame.hidden = true; }));
const label = document.createElement('label');
label.textContent = 'Credential offer or verification request';
label.style.cssText = 'display:block;margin-top:16px;font-weight:600';
const input = document.createElement('textarea');
input.rows = 3; input.placeholder = 'Paste the credential offer URL or openid4vp:// request';
input.setAttribute('aria-label', 'Credential offer or verification request');
input.style.cssText = 'box-sizing:border-box;width:100%;margin:8px 0;font:14px/1.4 system-ui;padding:10px;border:1px solid #aab5c5;border-radius:8px';
const message = document.createElement('p');
message.setAttribute('role', 'status');
const submit = makeButton('Use in this wallet', async () => {
  let uri = input.value.trim();
  if (!uri) { message.textContent = 'Paste an offer or request first.'; return; }
  if (uri.startsWith('https://')) {
    const parsed = new URL(uri);
    if (parsed.origin !== 'https://sirosid-realeyes-siros-issuer.fly.dev' || !parsed.pathname.startsWith('/credential-offer/')) {
      message.textContent = 'Use an offer from this demo’s issuer.'; return;
    }
    uri = 'openid-credential-offer://?credential_offer_uri=' + encodeURIComponent(uri);
  }
  if (!/^(openid-credential-offer|openid4vp):/.test(uri)) { message.textContent = 'Use a credential offer or OpenID4VP request.'; return; }
  submit.disabled = true;
  message.textContent = 'Processing in this wallet…';
  try { await routeUri(uri); input.value = ''; message.textContent = document.getElementById('out').textContent; }
  finally { submit.disabled = false; }
});
section.append(heading, description, controls, frameHost, label, input, submit, message);
document.getElementById('presence').after(section);
