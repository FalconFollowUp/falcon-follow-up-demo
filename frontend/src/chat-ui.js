// Team chat for coaches and players: its data, live updates and unread count. The server decides who may see what.
// What you see is React (react/ChatPage.tsx), loaded when Chat is first opened. Live updates come over a WebSocket;
// if it drops, we ask every few seconds.
import { createCalls } from './calls.js';
import { DEMO } from './demo-mode.js';

/** "14:05" today, "Mon" this week, otherwise "Nov 21". */
export function shortTime(iso, now = new Date()) {
  if (!iso) return '';
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if ((now - d) / 86400000 < 6) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Conversations whose title or member names match the search. */
export function filterChats(chats, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return chats;
  return chats.filter(c => c.title.toLowerCase().includes(q) || c.members.some(m => m.name.toLowerCase().includes(q)));
}

/** People in the picker whose name or role line matches the search (e.g. "coach", "WR", "Jordan"). */
export function filterPeople(people, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return people;
  return people.filter(p => `${p.name} ${p.detail || p.role}`.toLowerCase().includes(q));
}

/** What the picker's button does: one person → a 1-on-1, several → a group; in a group → add them. */
export function pickerAction(mode, count) {
  if (!count) return null;
  if (mode === 'add') return 'add';
  return count === 1 ? 'direct' : 'group';
}
export const PICKER_LABEL = { direct: 'Start chat', group: 'Create group', add: 'Add to group' };

export const totalUnread = (chats) => chats.reduce((n, c) => n + (c.unread || 0), 0);
export const initials = (name = '?') => name.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();

/** Chat's data and actions, without any drawing. `get()` gives the current state, a new object after every change. */
export function createChatStore({ me, api, notify, onUnread = () => {}, openAttachment = () => {} }) {
  let state = { chats: [], people: [], current: null, messages: [], picker: null }, visible = false, ws = null;
  const listeners = new Set();
  const set = (patch) => { state = { ...state, ...patch }; listeners.forEach(f => f()); };
  /** Runs an action; a refusal or a lost connection is shown as a message. True when it worked. */
  const attempt = async (run) => { try { await run(); return true; } catch (error) { notify(error.message, true); return false; } };

  async function loadChats() {
    let chats; try { chats = await api('/chat/chats'); } catch { return; }
    const fresh = state.current && chats.find(c => c.id === state.current.id);
    set({ chats, ...(state.current ? (fresh ? { current: { ...state.current, ...fresh } } : { current: null, messages: [] }) : {}) });
    onUnread(totalUnread(chats));
  }
  const loadPeople = async () => set({ people: await api('/chat/people') });
  async function loadMessages(full = false) {
    const id = state.current?.id; if (!id) return;
    const after = full || !state.messages.length ? 0 : state.messages[state.messages.length - 1].id;
    try {
      const fresh = await api(`/chat/chats/${id}/messages${after ? `?after=${after}` : ''}`);
      if (state.current?.id !== id) return;   // another chat was opened while this one was loading
      const known = new Set(state.messages.map(m => m.id));
      set({ messages: full ? fresh : [...state.messages, ...fresh.filter(m => !known.has(m.id))] });
    } catch (error) { if (state.current?.id === id) { notify(error.message, true); set({ current: null, messages: [] }); } }
    await loadChats();
  }
  async function open(id) {
    await attempt(async () => {
      set({ current: state.chats.find(c => c.id === id) || await api(`/chat/chats/${id}`), messages: [], picker: null });
      await loadMessages(true);
    });
  }

  const actions = {
    open,
    back: () => set({ current: null, messages: [] }),
    openPicker: (kind) => attempt(async () => { await loadPeople(); set({ picker: kind }); }),
    closePicker: () => set({ picker: null }),
    /** One person starts a 1-on-1, several a group; in a group it adds them. */
    pick: (ids, groupName) => attempt(async () => {
      const action = pickerAction(state.picker, ids.length), people = state.people;
      if (action === 'add') {
        await api(`/chat/chats/${state.current.id}/members`, { member_ids: ids });
        notify(`Added ${ids.length === 1 ? people.find(p => p.id === ids[0])?.name || '1 person' : `${ids.length} people`}. They'll see new messages from now on.`);
        set({ picker: null }); await loadChats(); return;
      }
      const name = groupName.trim() || people.filter(p => ids.includes(p.id)).map(p => p.name.split(' ')[0]).concat('me').join(', ').slice(0, 60);
      const chat = action === 'direct' ? await api('/chat/direct', { user_id: ids[0] }) : await api('/chat/groups', { name, member_ids: ids });
      set({ picker: null }); await loadChats(); await open(chat.id);
    }),
    invite: (playerId) => attempt(async () => {
      const made = await api('/team/invites', { player_id: playerId });
      set({ people: state.people.map(p => (p.player_id === playerId && !p.has_account ? { ...p, invite_code: made.code } : p)) });
      globalThis.navigator?.clipboard?.writeText(made.code).catch(() => {});
      notify(`Invite code ${made.code} for ${state.people.find(p => p.player_id === playerId)?.name || 'the player'}. Give it to them to sign up; then they can chat.`);
    }),
    send: async (text, attachment) => {
      if (!state.current || (!text.trim() && !attachment)) return false;
      const sent = await attempt(() => api(`/chat/chats/${state.current.id}/messages`, { text, ...(attachment ? { attachment } : {}) }));
      if (sent) await loadMessages();
      return sent;
    },
    shareable: () => api('/chat/shareable').catch(() => []),
    deleteMessage: (id) => attempt(async () => { await api(`/chat/messages/${id}`, undefined, 'DELETE'); await loadMessages(true); }),
    report: (id, reason) => attempt(async () => { await api(`/chat/messages/${id}/report`, { reason }); notify('Reported. A coach will look at it.'); }),
    rename: (name) => attempt(async () => { await api(`/chat/chats/${state.current.id}`, { name }, 'PATCH'); await loadChats(); }),
    remove: (userId) => attempt(async () => { await api(`/chat/chats/${state.current.id}/members/${userId}`, undefined, 'DELETE'); await loadChats(); }),
    leave: () => attempt(async () => { await api(`/chat/chats/${state.current.id}/members/${me.id}`, undefined, 'DELETE'); set({ current: null, messages: [] }); await loadChats(); }),
    block: (userId, on) => attempt(async () => { await api(`/chat/block/${userId}`, { blocked: on }); await loadPeople(); notify(on ? 'Blocked.' : 'Unblocked.'); }),
    startCall: (kind) => calls.start(state.current.id, kind, state.current.title),
    joinCall: () => calls.join(state.current.id, state.current.call.kind, state.current.title),
    openAttachment,
  };

  // Live updates: the socket says "chat N changed"; we fetch the new messages over HTTP.
  const online = () => ws?.readyState === 1;
  function connect() {
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/chat/ws`); } catch { ws = null; return; }
    ws.onmessage = (ev) => {
      let data; try { data = JSON.parse(ev.data); } catch { return; }
      if (String(data.type).startsWith('call.')) { calls.handle(data); return; }
      if (data.chat_id === state.current?.id && visible) loadMessages(); else loadChats();
    };
    ws.onclose = () => { ws = null; if (!stopped) setTimeout(connect, 5000); };
  }
  const nameOf = (id) => [...(state.current?.members || []), ...state.people, ...state.chats.flatMap(c => c.members)].find(m => m.id === id)?.name || 'Someone';
  const calls = createCalls({ me, api, notify, nameOf, onChange: () => { set({}); loadChats(); },
    send: (obj) => { if (online()) ws.send(JSON.stringify(obj)); else notify('Connection to the app was lost. Try again in a moment.', true); } });
  let stopped = false;
  // Online demo: live connections are off and nobody else can change a visitor's private copy, so check rarely.
  if (!DEMO) connect();
  const poll = setInterval(() => {
    if (online()) { ws.send('ping'); return; }
    if (document.hidden) return;   // a tab in the background doesn't keep asking
    if (state.current && visible) loadMessages(); else loadChats();
  }, DEMO ? 60000 : 5000);
  loadChats();

  return {
    me, actions,
    get: () => state,
    subscribe: (f) => { listeners.add(f); return () => listeners.delete(f); },
    inCall: (chatId) => calls.active === chatId,
    setVisible(on) {
      visible = on; if (!on) return;
      if (!state.people.length) loadPeople().catch(() => {});
      if (state.current) loadMessages(); else loadChats();
    },
    stop() { stopped = true; clearInterval(poll); ws?.close(); },
  };
}

/** Puts Chat in `el`. The unread count works from the start; the page itself loads when Chat is first shown. */
export function mountChat(el, options) {
  const store = createChatStore(options);
  let page = null;
  el.classList.add('chat');
  function load() {
    el.innerHTML = '<p class="chat-empty">Loading…</p>';
    page = import('./react/chat-mount.tsx').then(m => { el.replaceChildren(); return m.mountChatPage(el, store); })
      .catch(() => { page = null; el.innerHTML = '<p class="chat-empty">Chat could not load. Open it again to retry.</p>'; return () => {}; });
  }
  return {
    show() { store.setVisible(true); if (!page) load(); },
    hide() { store.setVisible(false); },
    stop() { store.stop(); page?.then(unmount => unmount()); },
  };
}
