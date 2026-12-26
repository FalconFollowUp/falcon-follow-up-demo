import test from 'node:test';
import assert from 'node:assert/strict';
import { demoSignIn, resetMyDemo, DEMO_BANNER } from '../src/demo-mode.js';

const reply = (status, body) => async (url, init) => ({ ok: status < 300, status, json: async () => ({ ...body, url, method: init.method }) });

test('demo sign-in and "Reset my demo" call the server and pass on its message when refused', async () => {
  assert.deepEqual(await demoSignIn('coach', reply(200, { user: { role: 'coach' } })), { role: 'coach' });
  await assert.rejects(demoSignIn('coach', reply(503, { detail: 'The online demo is full right now. Please try again in a few minutes.' })), /full/);
  let called;
  assert.deepEqual(await resetMyDemo(async (url, init) => { called = [url, init.method]; return { ok: true, json: async () => ({ user: { role: 'player' } }) }; }), { role: 'player' });
  assert.deepEqual(called, ['/api/auth/demo/reset', 'POST']);
  await assert.rejects(resetMyDemo(reply(401, {})), /could not be reset/);
  assert.match(DEMO_BANNER, /made-up data/);
});

test('the online demo says its AI results are prepared, not live', async () => {
  const { DEMO_AI_LABEL } = await import('../src/demo-mode.js');
  assert.match(DEMO_BANNER, /prepared examples, not live AI/);
  assert.match(DEMO_AI_LABEL, /No live AI/);
});

test('/coach opens the coach demo only, and is remembered in the tab', async () => {
  const { coachOnlyVisit } = await import('../src/demo-mode.js');
  const kept = new Map(), storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.deepEqual(coachOnlyVisit('/', storage), { linked: false, coachOnly: false });
  assert.deepEqual(coachOnlyVisit('/login', storage), { linked: false, coachOnly: false });
  assert.deepEqual(coachOnlyVisit('/coach', storage), { linked: true, coachOnly: true });
  assert.deepEqual(coachOnlyVisit('/', storage), { linked: false, coachOnly: true });
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  assert.deepEqual(coachOnlyVisit('/coach', blocked), { linked: true, coachOnly: true });
});

test('handwriting and photos: the demo says live AI is off, and never mentions uploads', async () => {
  const { DEMO_READING_OFF, DEMO_ASK_LINE, DEMO_RECAP_LINE } = await import('../src/demo-mode.js');
  for (const from of ['pen', 'photo']) { assert.match(DEMO_READING_OFF[from], /live AI, which is off in the online demo/); assert.match(DEMO_READING_OFF[from], /Type the note instead to try Recap/); assert.doesNotMatch(DEMO_READING_OFF[from], /upload/i); }
  assert.doesNotMatch(DEMO_ASK_LINE, /Switch to Live/); assert.match(DEMO_RECAP_LINE, /made by code/);
});
