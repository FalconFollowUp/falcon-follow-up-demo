// The player version: the frame (menu, addresses, messages, tour). Every page is built with React (src/react), which
// loads when the first one opens.
// Everything comes from /api/me/..., which the server limits to this player's own items and
// to what the coach shared. Nothing here can change coach data.
import './player.scss';
import './strategy.scss';
import { mountChat } from './chat-ui.js';
import { startTour, shouldStart, tourActive, rememberTour } from './tour.js';
import { PLAYER_PAGES, playerAddress, playerPage, signInAddress } from './player-routes.js';
import { aiError, mountAiStatus } from './ai-status.js';
import './chat.scss';
import './tour.scss';
import './touch.scss';

const esc = (s = '') => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Health (workouts, check-offs) is planned: see docs/roadmap.md. It is left out of the menu until it exists.

export function startPlayerApp(root, user) {
  let page = 'home', me = null, signingOut = false;
  async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
    const res = await fetch(`/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (res.status === 401) { if (!signingOut) location.replace(signInAddress(location.pathname)); throw Error('Please sign in.'); }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const error = aiError(data); if (error.aiOff) window.dispatchEvent(new CustomEvent('falcon:ai-off')); throw error; }
    return data;
  }
  document.title = 'Home | Falcon Follow-up';
  root.innerHTML = `<div class="player-app">
    <aside class="pa-side"><a class="pa-brand" href="/workspace"><span class="pa-logo">F.</span><span>Falcon<small>Follow-up</small></span></a>
      <nav aria-label="Player pages">${PLAYER_PAGES.map(([id, label]) => `<button type="button" data-page="${id}">${label}</button>`).join('')}</nav>
      <div class="pa-who"><strong data-name>${esc(user.name || user.email)}</strong><small>Player · ${esc(user.email)}</small><button type="button" class="pa-signout" data-signout>Sign out</button></div></aside>
    <main class="pa-main"><header class="pa-top"><h1 data-title>Home</h1><span class="ai-status-slot" data-ai-status aria-live="polite"></span><span class="pa-lock">🔒 Only you and your coach see your homework. Your notes are private to you.</span></header>
      <div class="pa-toast" role="status" hidden></div><section data-content aria-live="polite"></section><section data-chat hidden></section></main></div>`;
  const $ = (s) => root.querySelector(s);
  const toast = (msg, bad) => { const t = $('.pa-toast'); t.textContent = msg; t.className = `pa-toast${bad ? ' bad' : ''}`; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3000); };

  let leaveReactPage = null;

  /** Opens a page and gives it its place in the browser's history, so Back, Forward and Reload work. */
  function open(next) {
    if (location.pathname !== playerAddress(next)) window.history.pushState(null, '', playerAddress(next));
    show(next);
  }
  window.addEventListener('popstate', () => show(playerPage(location.pathname)));

  let showTicket = 0;
  async function show(next) {
    const ticket = ++showTicket;   // a slower, older page load must never replace the page the player opened last
    page = next;
    leaveReactPage?.(); leaveReactPage = null;
    $('[data-chat]').hidden = page !== 'chat'; $('[data-content]').hidden = page === 'chat';
    if (page === 'chat') chat.show(); else chat.hide();
    const label = PLAYER_PAGES.find(([id]) => id === page)[1];
    root.querySelectorAll('[data-page]').forEach(b => b.closest('nav') && b.setAttribute('aria-current', String(b.dataset.page === page)));
    $('[data-title]').textContent = label; document.title = `${label} | Falcon Follow-up`;
    if (page === 'chat') return;
    $('[data-content]').innerHTML = '<p class="pa-empty">Loading…</p>';
    const box = document.createElement('div');   // React gets its own box, so it and the plain code never edit the same element
    try {
      const { mountPage } = await import('./react/mount.tsx');
      if (ticket !== showTicket) return;
      leaveReactPage = mountPage(box, page, { api, notify: toast, player: me?.player, userName: user.name }); $('[data-content]').replaceChildren(box);
    } catch {
      if (ticket === showTicket) $('[data-content]').innerHTML = '<section class="pa-card"><p class="pa-empty">This page could not load. Reload and try again.</p></section>';
    }
  }

  mountAiStatus(root.querySelector("[data-ai-status]"), { api, role: "player" }); // players see only "AI help isn't available right now"
  root.addEventListener('click', async e => {
    const nav = e.target.closest('[data-page]'); if (nav) { open(nav.dataset.page); return; }
    if (e.target.closest('[data-replay-tour]')) { runTour(); return; }
    if (e.target.closest('[data-signout]')) { signingOut = true; await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {}); location.replace('/login'); return; }
  });
  const chat = mountChat($('[data-chat]'), { me: user, api, notify: toast,
    onUnread: (n) => { const b = root.querySelector('[data-page="chat"]'); b.innerHTML = `Chat${n ? ` <i class="chat-unread-nav">${n > 99 ? '99+' : n}</i>` : ''}`; },
    openAttachment: (a) => open(a.kind === 'film' ? 'film' : 'strategy') });
  // The player tour: once per account, at the first sign-in; finished or closed is remembered on the account.
  function runTour() {
    startTour('player', { onEnd: (how) => { user.tours = { ...user.tours, player: how }; rememberTour('player', how).catch(() => {}); } });
  }
  api('/me').then(data => { me = data; if (data.player) $('[data-name]').textContent = data.player.name; if (!showTicket) show(playerPage(location.pathname));
    if (shouldStart(user, 'player') && !tourActive()) setTimeout(runTour, 500); })
    .catch(error => { $('[data-content]').innerHTML = `<section class="pa-card"><p class="pa-empty">${esc(error.message)}</p></section>`; });
}
