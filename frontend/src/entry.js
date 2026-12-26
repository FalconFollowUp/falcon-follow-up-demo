import './styles.scss';
import { DEMO, coachOnlyVisit, showDemoBanner, demoSignIn } from './demo-mode.js';
import { playerAddress, playerPage, signInAddress } from './player-routes.js';

showDemoBanner();

// A page file that does not load: while the page is closing (reload, sign-in) that doesn't matter and is ignored;
// otherwise the site was probably updated since this page opened, so the new version is loaded, at most once in 30 s.
let leaving = false;
addEventListener('beforeunload', () => { leaving = true; });
addEventListener('pagehide', () => { leaving = true; });
addEventListener('vite:preloadError', (event) => {
  if (leaving) { event.preventDefault(); return; }
  const last = Number(sessionStorage.getItem('falcon-reloaded-for-update') || 0);
  if (Date.now() - last < 30_000) return;   // already tried: let the error show instead of reloading again
  sessionStorage.setItem('falcon-reloaded-for-update', String(Date.now()));
  event.preventDefault();
  location.reload();
});

// Django checks a CSRF token on every change: send it back from its cookie on /api calls (same site only).
// Safari's engine (WebKit) can take a moment before document.cookie shows a cookie that just arrived, so the token
// the server also puts in its reply is used until the cookie can be read.
let tokenFromReply = '';
const csrfToken = () => document.cookie.split('; ').find(c => c.startsWith('csrftoken='))?.slice(10) || tokenFromReply;
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || (typeof input === 'string' ? 'GET' : input.method) || 'GET').toUpperCase();
  if (url.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    if (!csrfToken()) {
      tokenFromReply = await nativeFetch('/api/auth/csrf', { credentials: 'same-origin' })
        .then(r => r.json()).then(d => d.csrfToken || '').catch(() => '');
    }
    init = { ...init, credentials: 'same-origin', headers: { ...(init.headers || {}), 'X-CSRFToken': csrfToken() } };
  }
  return nativeFetch(input, init);
};

const route = window.location.pathname.replace(/\/$/, '') || '/';
const app = document.querySelector('#app');

async function whoAmI() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (res.status === 401) return null;
    if (!res.ok) throw Error();
    return (await res.json()).user;
  } catch {
    app.innerHTML = '<p style="padding:40px;font-family:sans-serif">The app server is not running. Start the backend on port 8001, then reload.</p>';
    throw Error('backend offline');
  }
}

const playerRoute = route === '/player' || route.startsWith('/player/');
if (route === '/workspace' || playerRoute) {
  whoAmI().then(user => {
    if (!user) { location.replace(signInAddress(route)); return; }
    if (playerRoute && user.role !== 'player') { location.replace('/workspace'); return; }   // player pages are for player accounts
    window.__falconUser = user;
    if (user.role === 'player') {
      window.history.replaceState(null, '', playerAddress(playerPage(location.pathname)));   // /workspace opens Home
      import('./player-app.js').then(m => m.startPlayerApp(app, user));
    } else {
      import('./roster-store.js').then(m => m.loadRoster()).then(() => import('./main.js'));
    }
  }).catch(() => {});
} else if (route.startsWith('/pack/')) {
  import('./film.scss');
  import('./pack-page.js').then(m => m.renderPack(app, route.slice(6)));
} else {
  import('./login.scss');
  import('./login-page.js').then(async m => {
    // Already signed in? Go straight to the right version.
    const user = await whoAmI().catch(() => null);
    const visit = DEMO ? coachOnlyVisit(route, window.sessionStorage) : { linked: false, coachOnly: false };
    const wrongRole = visit.linked && user?.role === 'player';   // /coach, opened while viewing as a player
    if (user && route !== '/signup' && !wrongRole) { location.replace('/workspace'); return; }
    if (visit.linked) {
      // The shared /coach address goes straight to the coach's Home: sign in as the demo coach without showing the
      // sign-in page. If the demo refuses, the sign-in page appears below and says why.
      app.innerHTML = '<p class="demo-opening" role="status">Opening the demo…</p>';
      try { await demoSignIn('coach'); location.replace('/workspace'); return; } catch { /* fall through to the page */ }
    }
    m.renderLogin(app, { signup: route === '/signup' && !DEMO, coachOnly: visit.coachOnly });
    if (visit.linked) app.querySelector('[data-demo="coach"]')?.click();   // if it is refused, the page shows why and the button stays
  });
}
