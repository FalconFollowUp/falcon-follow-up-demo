import assert from 'node:assert/strict';
import test from 'node:test';
import { groupByDay } from '../src/calendar-days.js';
import { PLAYER_PAGES, afterSignIn, playerPage, signInAddress } from '../src/player-routes.js';
import { homeworkStatus } from '../src/homework.js';

test('homework status is worked out from dates', () => {
  assert.equal(homeworkStatus({ completed: true, due_date: '2026-01-01' }, '2026-11-24'), 'done');
  assert.equal(homeworkStatus({ due_date: '2026-11-20' }, '2026-11-24'), 'late');
  assert.equal(homeworkStatus({ due_date: '2026-11-26' }, '2026-11-24'), 'soon');
  assert.equal(homeworkStatus({ due_date: '2026-12-20' }, '2026-11-24'), 'open');
  assert.equal(homeworkStatus({ due_date: null }, '2026-11-24'), 'open');
});

test('calendar groups events by day in order, and the player menu has no coach tools', () => {
  const days = groupByDay([{ start_at: '2026-11-26T15:00', title: 'B' }, { start_at: '2026-11-25T09:00', title: 'A' }, { start_at: '2026-11-26T08:00', title: 'C' }]);
  assert.deepEqual(days.map(([d, list]) => [d, list.map(e => e.title)]), [['2026-11-25', ['A']], ['2026-11-26', ['C', 'B']]]);
  const pages = PLAYER_PAGES.map(([id]) => id);
  assert.deepEqual(pages, ['home', 'homework', 'calendar', 'notes', 'film', 'strategy', 'chat', 'settings']);
  for (const coachOnly of ['players', 'assistant', 'team', 'meetings']) assert.ok(!pages.includes(coachOnly));
});

test('player addresses: unknown pages open Home, and sign-in returns only to one of the app\'s own player pages', () => {
  assert.deepEqual(['/player/calendar', '/player/chat/', '/player', '/player/health', '/workspace'].map(playerPage), ['calendar', 'chat', 'home', 'home', 'home']);
  assert.equal(signInAddress('/player/film'), '/login?next=/player/film');
  assert.equal(signInAddress('/workspace'), '/login');
  assert.equal(afterSignIn('?next=/player/film', 'player'), '/player/film');
  assert.equal(afterSignIn('?next=/player/film', 'coach'), '/workspace');
  for (const bad of ['https://example.com', '//example.com/player/film', '/player/film/../../admin', '/player/nothing', 'javascript:alert(1)', ''])
    assert.equal(afterSignIn(`?next=${encodeURIComponent(bad)}`, 'player'), '/workspace', bad);
});
