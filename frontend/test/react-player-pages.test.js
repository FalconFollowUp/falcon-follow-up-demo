import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Node can't run .tsx files by itself: Vite turns them into JavaScript first, as it does for the app.
test('player pages in React: homework and calendar lists, escaped text, empty and loading states', async () => {
  const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  try {
    const { HomeworkList, HomeworkPage } = await vite.ssrLoadModule('/src/react/HomeworkPage.tsx');
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(createElement(HomeworkList, { rows: [
      { text: 'Watch <b>film</b>', date: '2026-11-20', due_date: '2026-11-21', skill: 'Footwork' },
      { text: 'Stretch', date: '2026-11-20', due_date: null, skill: 'Not specified', completed: true },
    ] }));
    assert.match(html, /class="hw hw-late"><span class="hw-chip">Late/);
    assert.match(html, /Watch &lt;b&gt;film&lt;\/b&gt;/);
    assert.match(html, /From Fri, Nov 20 · due Sat, Nov 21 · Footwork/);
    assert.match(html, /class="hw hw-done"><span class="hw-chip">Done<\/span><div><strong>Stretch<\/strong><small>From Fri, Nov 20 · no due date<\/small>/);
    assert.match(renderToStaticMarkup(createElement(HomeworkList, { rows: [] })), /No homework right now/);
    assert.match(renderToStaticMarkup(createElement(HomeworkPage, { api: async () => [] })), /Loading…/);
    const { EventList } = await vite.ssrLoadModule('/src/react/CalendarPage.tsx');
    const days = renderToStaticMarkup(createElement(EventList, { events: [
      { type: 'game', title: 'Home <i>game</i>', start_at: '2026-11-28T15:30', location: 'Main field', opponent: 'Hawks' },
      { type: 'practice', title: 'Practice', start_at: '2026-11-27T09:00' },
    ] }));
    assert.ok(days.indexOf('Fri, Nov 27') < days.indexOf('Sat, Nov 28'));
    assert.match(days, /class="ev ev-game"><span class="ev-type">game<\/span><div><strong>Home &lt;i&gt;game&lt;\/i&gt;<\/strong><small>15:30 · Main field · vs Hawks</);
    assert.match(renderToStaticMarkup(createElement(EventList, { events: [] })), /Nothing on the team calendar/);
    const { FilmPlayer } = await vite.ssrLoadModule('/src/react/FilmPage.tsx');
    const film = f => renderToStaticMarkup(createElement(FilmPlayer, { film: { id: 7, title: 'Week 3', ...f } }));
    assert.match(film({ source_type: 'upload', playable: true }), /<video[^>]*src="\/api\/films\/7\/stream"/);
    assert.match(film({ link_kind: 'youtube', embed_id: 'abc', link: 'https://youtu.be/abc' }), /src="https:\/\/www\.youtube-nocookie\.com\/embed\/abc"/);
    assert.match(film({ link_kind: 'vimeo', embed_id: '12' }), /src="https:\/\/player\.vimeo\.com\/video\/12"/);
    assert.match(film({ link: 'https://example.com/film' }), /href="https:\/\/example\.com\/film" target="_blank" rel="noopener noreferrer"/);
    assert.match(film({ source_type: 'upload', playable: false }), /can&#x27;t play in the browser yet/);
    const { ChatPage } = await vite.ssrLoadModule('/src/react/ChatPage.tsx');
    const chat = { id: 1, kind: 'group', title: 'WR <b>', members: [{ id: 5, name: 'Me', role: 'player' }, { id: 6, name: 'Coach', role: 'coach' }], unread: 2 };
    const state = { chats: [chat], people: [], current: chat, picker: null, messages: [
      { id: 1, at: '2026-11-27T10:00:00', text: '<i>hi</i>', author: { name: 'Coach' } }, { id: 2, at: '2026-11-27T10:01:00', text: 'yes', mine: true, author: { name: 'Me' } },
      { id: 3, at: '2026-11-27T10:02:00', text: null, deleted: true, mine: true, author: { name: 'Me' } }] };
    const page = renderToStaticMarkup(createElement(ChatPage, { store: { me: { id: 5 }, actions: {}, get: () => state, subscribe: () => () => {}, inCall: () => false } }));
    assert.match(page, /&lt;i&gt;hi&lt;\/i&gt;/); assert.match(page, /<h3>WR &lt;b&gt;<\/h3><small>2 members · You, Coach</);
    assert.match(page, /chat-badge">2</); assert.equal(page.match(/data-report/g).length, 1); assert.equal(page.match(/data-delete/g).length, 1);   // own messages: Delete; others: Report
    assert.match(page, /Message deleted/); assert.doesNotMatch(page, /data-rename|data-remove/);   // not the owner
    const { NoteList } = await vite.ssrLoadModule('/src/react/NotesPage.tsx');
    const notes = renderToStaticMarkup(createElement(NoteList, { notes: [{ id: 3, body: 'Ask <coach>\nabout film', updated_at: '2026-11-27T10:00:00' }], onDelete() {} }));
    assert.match(notes, /<p>Ask &lt;coach&gt;<br\/?>about film<\/p><small>Fri, Nov 27<\/small>/);
    assert.match(renderToStaticMarkup(createElement(NoteList, { notes: [], onDelete() {} })), /No notes yet/);
  } finally { await vite.close(); }
});
