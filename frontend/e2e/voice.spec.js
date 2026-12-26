// Voice notes and Talk, with a computer-made sound as the microphone and stand-ins for the browser's speech-to-text and
// reading voice. No real microphone, no real voices, nothing played out loud. It does not measure how well speech is understood.
import { test, expect } from '@playwright/test';
import { signIn, openView, COACH } from './helpers.js';

// Both flags: the cut-down Chromium used in the automatic checks has no window to answer the microphone question in.
const BROWSER = process.env.E2E_BROWSER || 'chromium';
// A pretend microphone: Chromium takes these switches, Firefox these settings; other browsers (WebKit) get none.
test.use({ launchOptions: BROWSER === 'chromium'
  ? { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.FAKE_SILENCE ? [`--use-file-for-fake-audio-capture=${process.env.FAKE_SILENCE}`] : [])] }
  : BROWSER === 'firefox' ? { firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true } } : {} });
/** Lets the page use the microphone without asking (Firefox has no such permission to grant: its settings above do it). */
const allowMicrophone = (context) => (BROWSER === 'firefox' ? Promise.resolve() : context.grantPermissions(['microphone']));

async function standIns(page) {
  await page.addInitScript(() => {
    window.heard = { active: 0, read: [] };
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() { window.heard.active++; window.heard.now = this; }
      stop() { window.heard.active--; setTimeout(() => this.onend?.(), 0); }
    };
    window.say = (text, isFinal = true) => window.heard.now.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] });
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [{ lang: 'en-US', localService: true }], cancel() {}, speak(u) { window.heard.read.push(u.text); setTimeout(() => u.onend?.(), 30); } } });
  });
}
/** Starts recording; if it doesn't start, the failure shows what the app said. */
async function startMic(page) {
  await page.click('[data-mic]');
  await expect.poll(() => page.evaluate(() => ['[data-mic-label]', '[data-voice-live]', '#message'].map(q => document.querySelector(q)?.textContent.trim()).join(' | ')), { timeout: 10_000 }).toMatch(/^Stop/);
}
/** The loudest sample (0 to 1) the microphone gives in 2.5 seconds, with the app's settings and without any clean-up. */
const hearing = (page) => page.evaluate(async () => {
  const listen = async (audio) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio }), ctx = new AudioContext({ sampleRate: 16000 }), an = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(an); await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 1000))]);
    let top = 0; const buf = new Float32Array(an.fftSize);
    for (let n = 0; n < 50; n++) { an.getFloatTimeDomainData(buf); for (const v of buf) top = Math.max(top, Math.abs(v)); await new Promise(r => setTimeout(r, 50)); }
    const state = ctx.state; stream.getTracks().forEach(t => t.stop()); ctx.close(); return [Number(top.toFixed(4)), state];
  };
  const [likeTheApp, sound] = await listen({ channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false });
  const [plain] = await listen({ channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
  return { likeTheApp, plain, sound };
});
const active = (page) => page.evaluate(() => window.heard.active);
async function openVoice(page) { await signIn(page, COACH); await openView(page, 'desk'); await page.locator('[data-input="voice"]').first().click(); await page.check('[data-group-consent]'); }

test('voice note: bars move, pause really stops, and one press makes the Recap', async ({ page, context }) => {
  test.skip(BROWSER !== 'chromium', "needs Chromium's pretend microphone; Firefox and WebKit test builds have none");
  test.skip(Boolean(process.env.FAKE_SILENCE), 'needs sound');
  await allowMicrophone(context); await standIns(page); await openVoice(page);
  await startMic(page);
  await expect(page.locator('[data-mic-pause]')).toBeVisible();
  // A test computer may have no sound system, or a pretend microphone that stays silent. The test listens for itself, with
  // the same settings as the app: when sound arrives the bars must move, and the words must arrive either way.
  const mic = await hearing(page); console.log('pretend microphone, loudest sample:', JSON.stringify(mic));
  if (mic.likeTheApp > 0.01) await expect(page.locator('[data-mic-level] i.on').first()).toBeVisible();
  await page.evaluate(() => window.say('Jordan will watch ten slant clips by Monday.'));
  await page.click('[data-mic-pause]');
  await expect(page.locator('[data-rec-word]')).toHaveText('Paused'); expect(await active(page)).toBe(0);
  const clock = await page.locator('[data-voice-timer]').textContent(); await page.waitForTimeout(1500);
  await expect(page.locator('[data-voice-timer]')).toHaveText(clock);
  await page.click('[data-mic-pause]'); await expect(page.locator('[data-rec-word]')).toHaveText('Recording'); expect(await active(page)).toBe(1);
  await page.evaluate(() => window.say('Taylor will bring the route sheet on Friday.'));
  await page.click('[data-mic]');
  expect(await active(page)).toBe(0);
  // Beeps are not voices, so the words may come as plain text or as lines to check: both must reach the note.
  const use = page.locator('[data-lines-recap]'), box = page.locator('#note-editor-root textarea:visible').first();
  await expect(use.or(box).first()).toBeVisible({ timeout: 30_000 });
  if (await use.isVisible()) await use.click(); else { await expect(box).toHaveValue(/route sheet/); await page.click('#note-editor-root [data-recap]'); }
  await expect(page.locator('.recap-todos')).toContainText('Jordan'); await expect(page.locator('.recap-todos')).toContainText('Taylor');
});

test('voice note: a blocked microphone says so and records nothing', async ({ page }) => {
  test.skip(Boolean(process.env.FAKE_SILENCE), 'needs sound');
  await standIns(page); await openVoice(page);
  await page.evaluate(() => {   // WebKit's test build has no navigator.mediaDevices at all, so it is made here too
    const refuse = async () => { throw new DOMException('no', 'NotAllowedError'); };
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = refuse;
    else Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: refuse }, configurable: true });
    // Where speaker grouping is off (Safari's engine), speech-to-text itself meets the blocked microphone.
    window.SpeechRecognition.prototype.start = function () { window.heard.active++; window.heard.now = this; setTimeout(() => this.onerror?.({ error: 'not-allowed' }), 0); };
  });
  await page.click('[data-mic]');
  await expect(page.locator('#message')).toContainText('The microphone is blocked'); expect(await active(page)).toBe(0);
  await expect(page.locator('[data-mic-label]')).toHaveText('Start talking');
});

test('voice note: a computer whose sound system never starts still takes the words', async ({ page, context }) => {
  test.skip(Boolean(process.env.FAKE_SILENCE), 'needs sound');
  await allowMicrophone(context); await standIns(page);
  await page.addInitScript(() => { Object.defineProperty(AudioContext.prototype, 'state', { get: () => 'suspended' }); AudioContext.prototype.resume = () => new Promise(() => {}); });
  await openVoice(page); await startMic(page);
  await expect(page.locator('[data-mic-level]')).toBeHidden();   // no recording of its own, so no bars that never move
  await page.evaluate(() => window.say('Remember the punt team.')); await page.click('[data-mic]');
  await expect(page.locator('#note-editor-root textarea:visible').first()).toHaveValue(/punt team/, { timeout: 10_000 });
});

test('voice note: leaving the page stops the microphone and keeps the words', async ({ page, context }) => {
  test.skip(Boolean(process.env.FAKE_SILENCE), 'needs sound');
  await allowMicrophone(context); await standIns(page); await openVoice(page);
  await startMic(page);
  await page.evaluate(() => window.say('Remember the red zone plan.'));
  await openView(page, 'chat');
  await expect(page.locator('#message')).toContainText('Recording stopped'); expect(await active(page)).toBe(0);
  await page.waitForTimeout(1500); await expect(page.locator('#message')).toContainText('Recording stopped');   // not replaced by a later message
  await openView(page, 'desk');
  await expect.poll(() => page.locator('#note-editor-root').evaluate(e => [...e.querySelectorAll('textarea')].map(t => t.value).join(' ') + e.innerText), { timeout: 30_000 }).toContain('red zone plan');
});

test('voice note: silence is noticed early', async ({ page, context }) => {
  test.skip(!process.env.FAKE_SILENCE, 'Set FAKE_SILENCE to a silent .wav.');
  await allowMicrophone(context); await standIns(page); await openVoice(page);
  await page.click('[data-mic]');
  await expect(page.locator('[data-mic-hint]')).toContainText("can't hear you", { timeout: 9000 });
  await page.evaluate(() => window.say('hello')); await expect(page.locator('[data-mic-hint]')).toBeHidden();
});

test('talk: ask out loud, hear the same answer that is shown, then ask again', async ({ page }) => {
  test.skip(Boolean(process.env.FAKE_SILENCE), 'needs sound');
  await standIns(page); await signIn(page, COACH);
  await page.locator('[data-open-ask]').first().click(); await page.click('[data-talk]');
  await expect(page.locator('[data-talk-state]')).toContainText('Listening');
  await page.evaluate(() => window.say('What is late'));
  await expect(page.locator('.bubble.user')).toHaveText('What is late', { timeout: 6000 });
  await expect.poll(() => page.evaluate(() => window.heard.read.length), { timeout: 15_000 }).toBeGreaterThan(0);
  const shown = (await page.locator('.answer-text').first().innerText()).replace(/\W+/g, ''), read = (await page.evaluate(() => window.heard.read.join(''))).replace(/\W+/g, '');
  expect(shown).toContain(read.slice(0, 40));
  await expect(page.locator('[data-talk-state]')).toContainText('Listening', { timeout: 15_000 }); expect(await active(page)).toBe(1);
  await page.click('[data-close-ask]'); expect(await active(page)).toBe(0);
});
