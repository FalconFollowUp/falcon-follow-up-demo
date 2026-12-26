// The public online demo is built with VITE_DEMO_MODE=1 (see Dockerfile). The server enforces every demo rule;
// this only changes what the page shows: demo buttons, the banner, no calls, no support emails, no university logo.
export const DEMO = import.meta.env?.VITE_DEMO_MODE === '1';
export const DEMO_BANNER = 'Demo with made-up data · AI results are prepared examples, not live AI · your changes stay in this browser';
// Online demo: no live AI. "Find homework", recaps, Ask and briefs show prepared examples or results made by code.
export const DEMO_AI_LABEL = 'Online demo: AI results are prepared examples or made by code. No live AI is used.';
// Shown on the page itself, so the drawing or photo is never sent anywhere. The server refuses it too (accounts/demo.py).
export const DEMO_READING_OFF = {
  pen: 'Turning handwriting into text uses live AI, which is off in the online demo. Type the note instead to try Recap. You can still save your drawing with the note.',
  photo: 'Reading text from photos uses live AI, which is off in the online demo. Type the note instead to try Recap.',
};
export const DEMO_RECAP_LINE = 'Online demo: Recap is made by code from your note. Nothing is sent to AI.';
export const DEMO_ASK_LINE = 'Online demo: live AI is off, so answers are built by code from the saved records.';
export const DEMO_CREDIT = 'Lead developer and maintainer: Salma Hasannejad. Initial development contributions: Mohammad Javad Moghaddas Mehr. Started by team picInfiniti at the 2026 BGSU ACM/ACM-W Hackathon. Student project, not an official BGSU product. Demo uses made-up data.';
// Optional: put a logo you have permission to use (e.g. the hackathon or ACM chapter logo) at
// frontend/public/assets/event-logo.png and build with VITE_EVENT_LOGO=1. Without it, nothing is requested.
export const DEMO_COPYRIGHT = 'Copyright © 2026. All rights reserved by the respective copyright holders. The public demo is free to use.';
export const EVENT_LOGO = '/assets/event-logo.png';
export const EVENT_LOGO_READY = import.meta.env?.VITE_EVENT_LOGO === '1';

/** Signs in to a demo account ("coach" or "player") without a password. Online demo only. */
export async function demoSignIn(role, fetcher = fetch) {
  const res = await fetcher('/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ role }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(typeof data.detail === 'string' ? data.detail : 'The demo is not available right now. Try again in a minute.');
  return data.user;
}

/** The address for sharing, /coach, opens the coach demo directly and doesn't offer the player portal. Remembered for
 *  this browser tab, so signing out keeps it that way. Online demo only; the home page still offers both. */
export function coachOnlyVisit(route, storage) {
  const linked = route === '/coach';
  try {
    if (linked) storage.setItem('falcon.demo.coachOnly', '1');
    return { linked, coachOnly: linked || storage.getItem('falcon.demo.coachOnly') === '1' };
  } catch { return { linked, coachOnly: linked }; }   // storage can be blocked
}

/** "Reset my demo": back to the fresh made-up team, still signed in. Online demo only. */
export async function resetMyDemo(fetcher = fetch) {
  const res = await fetcher('/api/auth/demo/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: '{}' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(typeof data.detail === 'string' ? data.detail : 'The demo could not be reset. Reload the page and try again.');
  return data.user;
}

function resetButton(doc, onError) {
  // Each visitor works on a private copy of the made-up team; this puts it back to how it started.
  const reset = doc.createElement('button');
  reset.type = 'button'; reset.className = 'text-button demo-reset'; reset.textContent = 'Reset my demo';
  reset.addEventListener('click', async () => {
    reset.disabled = true; reset.textContent = 'Resetting…';
    try { await resetMyDemo(); doc.location.reload(); }
    catch (error) { reset.disabled = false; reset.textContent = 'Reset my demo'; onError(error.message); }
  });
  return reset;
}

/** The small "Demo" label on every page. Opening it shows the full notice, the credits, the copyright line and "Reset my
 *  demo". Phones: at the top of the page, in its flow. Larger screens: in the corner beside the menu (styles.scss). */
export function demoInfoSection(doc = document, { withReset = true } = {}) {
  const box = doc.createElement('details');
  box.className = 'demo-info';
  const summary = doc.createElement('summary');
  const tag = doc.createElement('span'); tag.className = 'demo-info-tag'; tag.textContent = 'Demo';
  summary.append(tag, doc.createTextNode(' Made-up data · no live AI'));
  const body = doc.createElement('div'); body.className = 'demo-info-body';
  const lines = [DEMO_BANNER, DEMO_CREDIT, DEMO_COPYRIGHT].map(text => { const p = doc.createElement('p'); p.textContent = text; return p; });
  const status = doc.createElement('p'); status.className = 'demo-info-status'; status.setAttribute('role', 'status');
  body.append(...lines);
  if (withReset) body.append(resetButton(doc, message => { status.textContent = message; }), status);
  box.append(summary, body);
  return box;
}

export function showDemoBanner(doc = document) {
  if (!DEMO || doc.querySelector('.demo-info')) return;
  const withReset = !['/login', '/signup'].includes(doc.location?.pathname);
  doc.body.prepend(demoInfoSection(doc, { withReset }));
  doc.body.classList.add('has-demo-banner');
}
