// The player pages and their addresses: /player/home, /player/calendar, ...

export const PLAYER_PAGES = [
  ['home', 'Home'], ['homework', 'My homework'], ['calendar', 'Calendar'], ['notes', 'My notes'],
  ['film', 'Film'], ['strategy', 'Strategy'], ['chat', 'Chat'], ['settings', 'Settings'],
];

export const playerAddress = (page) => `/player/${page}`;

/** The player page an address names; Home when it names none, or one that doesn't exist. */
export function playerPage(pathname) {
  const id = /^\/player\/([a-z]+)\/?$/.exec(pathname)?.[1];
  return PLAYER_PAGES.some(([page]) => page === id) ? id : 'home';
}

/** Where to sign in. A player page is remembered, so the player lands on it after signing in. */
export const signInAddress = (pathname) => /^\/player(\/|$)/.test(pathname) ? `/login?next=${playerAddress(playerPage(pathname))}` : '/login';

/** Where to go after signing in: the remembered player page (only ever one of the app's own), or the workspace. */
export function afterSignIn(search, role) {
  const next = new URLSearchParams(search).get('next') || '';
  return role === 'player' && next === playerAddress(playerPage(next)) ? next : '/workspace';
}
