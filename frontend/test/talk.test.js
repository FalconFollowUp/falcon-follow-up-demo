import test from 'node:test';
import assert from 'node:assert/strict';
import { startDictation, VOICE_ERRORS } from '../src/voice.js';
import { canTalk, createTalk, deviceVoice, spokenText } from '../src/talk.js';

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const result = (t, final) => Object.assign([{ transcript: t }], { isFinal: final });
function fakeMic() {
  const mic = { starts: 0, now: null };
  mic.Recognition = class { constructor() { mic.now = this; } start() { mic.starts += 1; this.live = true; } stop() { this.live = false; setTimeout(() => this.onend?.(), 0); } };
  mic.say = (t, final = true) => mic.now.onresult({ resultIndex: 0, results: [result(t, final)] });
  return mic;
}

test('dictation: pause, resume, unconfirmed words are kept, and the end is reported once', async () => {
  const mic = fakeMic(), got = []; let ends = 0, text = '';
  const stop = startDictation({ SpeechRecognition: mic.Recognition }, { onText() {}, onFinal: p => got.push(p), onEnd: t => { ends += 1; text = t; } });
  mic.say('first part', false); stop.pause(); await wait(5);
  assert.deepEqual(got, ['first part']); assert.equal(mic.now.live, false); assert.equal(mic.starts, 1);   // really off while paused
  stop.resume(); assert.equal(mic.starts, 2); mic.say('second part'); stop(); await wait(5); stop();
  assert.equal(ends, 1); assert.equal(text, 'first part second part');
  const b = fakeMic(); let done = 0; const stopB = startDictation({ SpeechRecognition: b.Recognition }, { onText() {}, onEnd: () => { done += 1; } });
  stopB.pause(); await wait(5); stopB(); assert.equal(done, 1);   // stopping while paused still finishes
});

test('dictation: a real error stops it with its own message; a browser that keeps ending does not loop for ever', async () => {
  const mic = fakeMic(), errors = [];
  startDictation({ SpeechRecognition: mic.Recognition }, { onText() {}, onError: m => errors.push(m) });
  mic.now.onerror({ error: 'no-speech' }); mic.now.onend(); assert.equal(mic.starts, 2);   // silence: it goes on listening
  mic.now.onerror({ error: 'network' }); mic.now.onend(); assert.deepEqual(errors, [VOICE_ERRORS.network]); assert.equal(mic.starts, 2);
  const loop = fakeMic(), said = []; startDictation({ SpeechRecognition: loop.Recognition }, { onText() {}, onError: m => said.push(m) });
  for (let i = 0; i < 20; i++) loop.now.onend();
  assert.ok(loop.starts < 8); assert.equal(said.length, 1);
});

test('talk: only voices on this device, and the answer is read without source codes', () => {
  const v = (lang, localService) => ({ lang, localService });
  assert.equal(deviceVoice([v('en-US', false)]), null);   // an online voice would send the answer away
  assert.equal(deviceVoice([v('en-US', false), v('de-DE', true), v('en-GB', true)]).lang, 'en-GB');
  assert.equal(spokenText('**Jordan** has 2 late items [S1], [S2]. See https://x.y/z .'), 'Jordan has 2 late items. See.');
  assert.equal(canTalk({ SpeechRecognition: class {} }), false);
});

function setup(options = {}) {
  const mic = fakeMic(), states = [], read = [], asked = [];
  const win = { SpeechRecognition: mic.Recognition, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    speechSynthesis: { getVoices: () => options.voices || [{ lang: 'en-US', localService: true }], cancel() {}, speak(u) { read.push(u.text); assert.equal(mic.now.live, false); if (!options.slow) setTimeout(() => u.onend(), 0); } } };
  const talk = createTalk({ win, silenceMs: 20, waitMs: options.waitMs || 400, ask: options.ask || (async q => { asked.push(q); return { reply: 'One. Two.' }; }), onState: (s, t) => states.push([s, t]) });
  return { mic, states, read, asked, talk };
}
test('talk: hears a question, reads the answer with the microphone off, then listens again', async () => {
  const { mic, states, read, asked, talk } = setup();
  talk.start(); mic.say('who is'); mic.say('late'); await wait(80);
  assert.deepEqual(asked, ['who is late']); assert.deepEqual(read, ['One.', 'Two.']);
  assert.deepEqual([...new Set(states.map(s => s[0]))], ['listening', 'thinking', 'speaking']); assert.equal(mic.now.live, true);
  talk.end(); await wait(5); assert.equal(talk.on, false); assert.equal(mic.now.live, false);
});
test('talk: ends by itself on silence, a failed answer, or a change that needs a tap; skip goes to the next question', async () => {
  const silent = setup({ waitMs: 20 }); silent.talk.start(); await wait(50); assert.match(silent.states.at(-1)[1], /did not hear/); assert.deepEqual(silent.asked, []);
  const failed = setup({ ask: async () => null }); failed.talk.start(); failed.mic.say('hi'); await wait(60); assert.equal(failed.talk.on, false); assert.deepEqual(failed.read, []);
  const change = setup({ ask: async () => ({ reply: 'Add practice?', needsTap: true }) }); change.talk.start(); change.mic.say('add practice'); await wait(60);
  assert.match(change.states.at(-1)[1], /Nothing changes by voice/); assert.equal(change.talk.on, false);
  const mute = setup({ voices: [{ lang: 'en-US', localService: false }] }); mute.talk.start(); mute.mic.say('hi'); await wait(60); assert.deepEqual(mute.read, []); assert.match(mute.states.at(-1)[1], /only shown on screen/);
  const slow = setup({ slow: true }); slow.talk.start(); slow.mic.say('hi'); await wait(60); assert.equal(slow.states.at(-1)[0], 'speaking'); slow.talk.skip(); assert.equal(slow.states.at(-1)[0], 'listening'); slow.talk.end();
});

test('the recap says when health or insurance sentences were not sent to Aivana', async () => {
  const { recapMarkup } = await import('../src/notes-editor.js');
  const recap = { origin: 'aivana', summary: 'x', key_points: [], to_dos: [], decisions: [], questions_to_follow_up: [] };
  assert.match(recapMarkup({ ...recap, held_back: 1 }), /1 sentence about health or insurance was not sent to Aivana\. This recap leaves it out\./);
  assert.match(recapMarkup({ ...recap, held_back: 2 }), /2 sentences about health or insurance were not sent/);
  assert.doesNotMatch(recapMarkup({ ...recap, held_back: 0 }), /not sent/);
});

test('System check shows each line with its state in words, and treats server text as text', async () => {
  const { systemCard } = await import('../src/settings-page.js');
  const html = systemCard([{ id: 'backup', label: 'Backup', state: 'todo', text: 'No <b>backup</b> found.' }, { id: 'ai', label: 'Aivana', state: 'ok', text: 'Connected.' }]);
  assert.match(html, /Needs attention/); assert.match(html, /\(OK\)/); assert.doesNotMatch(html, /<b>/);
});

test('Activity log lists who did what, newest first as given, with names shown as text', async () => {
  const { activityCard } = await import('../src/settings-page.js');
  const html = activityCard({ keep_days: 180, entries: [{ at: '2026-12-20T18:00:00+00:00', who: '<i>Coach</i>', role: 'coach', what: 'Opened note 3' }, { at: '2026-12-20T17:00:00+00:00', who: 'Jordan', role: 'player', what: 'Signed in' }] });
  assert.match(html, /Opened note 3/); assert.match(html, /Jordan \(player\): Signed in/); assert.match(html, /last 2 entries/); assert.doesNotMatch(html, /<i>/);
  assert.match(activityCard({ keep_days: 180, entries: [] }), /Nothing yet/);
});
