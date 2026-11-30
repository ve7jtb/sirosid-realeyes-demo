import { presentScanned } from '/client.js';
import { protocolRequest } from '/handoff-policy.mjs';

const query = new URL(location.href).searchParams;
if (query.has('request')) {
  const raw = query.get('request');
  const unique = query.getAll('request').length === 1;
  // Remove the request handle from this app's visible address/history entry.
  history.replaceState(null, '', '/');
  const panel = document.createElement('section');
  panel.style.cssText = 'margin:20px;padding:16px;border:2px solid #1c4587;border-radius:12px;background:white';
  const heading = document.createElement('h2'); heading.textContent = 'Request from SIROS verifier';
  const message = document.createElement('p'); message.setAttribute('role','status');
  const send = document.createElement('button'); send.textContent = 'Present to SIROS verifier';
  const cancel = document.createElement('button'); cancel.textContent = 'Cancel';
  panel.append(heading,message,send,cancel);
  document.getElementById('presence').after(panel);
  cancel.onclick = () => panel.remove();
  try {
    if (!unique) throw Error('Ambiguous request');
    const request = protocolRequest(raw);
    message.textContent = 'A separate SIROS verifier page requested a presentation. Continue only if you started that request. The result will appear in that browser tab.';
    send.onclick = async () => {
      send.disabled = cancel.disabled = true;
      message.textContent = 'Generating and submitting the requested proof…';
      try {
        await presentScanned(request);
        message.textContent = 'Proof submitted. Check the separate SIROS verifier tab for its result.';
      } catch {
        message.textContent = 'Presentation did not complete. Check the wallet status and start a new verifier request to retry.';
      }
      cancel.disabled = false; cancel.textContent = 'Close';
    };
  } catch {
    send.remove();
    message.textContent = 'This link is not a supported SIROS verifier request. Nothing was submitted.';
  }
}
