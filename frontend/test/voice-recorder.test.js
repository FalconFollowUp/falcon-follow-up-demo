import test from 'node:test';
import assert from 'node:assert/strict';
import { MIC_SETTINGS, loudness, startLocalRecording } from '../src/voice-recorder.js';

test('the recording asks for the browser noise suppression and echo cancellation, without automatic gain', async () => {
  assert.deepEqual(MIC_SETTINGS, { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false });
  let asked = null;
  const win = { navigator: { mediaDevices: { getUserMedia: async (c) => { asked = c; throw new Error('denied'); } } }, AudioContext: class {}, AudioWorkletNode: class {} };
  await assert.rejects(startLocalRecording(win), /microphone is blocked/);
  assert.deepEqual(asked, { audio: MIC_SETTINGS });
});

test('microphone problems say what to do, the microphone is never left on, and a pause leaves no gap', async () => {
  const refuse = (name) => ({ navigator: { mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error('x'), { name }); } } }, AudioContext: class {}, AudioWorkletNode: class {} });
  await assert.rejects(startLocalRecording(refuse('NotFoundError')), e => /No microphone was found/.test(e.message) && e.noMicrophone);
  await assert.rejects(startLocalRecording(refuse('NotReadableError')), /Another program is using the microphone/);
  let stopped = 0, port = {}; const track = { stop: () => { stopped += 1; }, addEventListener() {} }, stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const win = (broken) => ({ performance, navigator: { mediaDevices: { getUserMedia: async () => stream } }, AudioWorkletNode: class { port = port; },
    AudioContext: class { sampleRate = 16000; audioWorklet = { addModule: async () => { if (broken) throw new Error('no'); } }; createMediaStreamSource() { return { connect() {}, disconnect() {} }; } async close() {} } });
  await assert.rejects(startLocalRecording(win(true)), /could not record/); assert.equal(stopped, 1);
  const rec = await startLocalRecording(win(false)), say = v => port.onmessage({ data: new Float32Array(128).fill(v) });
  say(0.2); assert.ok(rec.level() > 0.5); rec.pause(); say(0.2); assert.equal(rec.level(), 0); rec.resume(); say(0.2);
  assert.equal((await rec.stop()).audio.length, 256);
  assert.equal(loudness(new Float32Array(128)), 0);
});
