import { VOICE_ERRORS } from './voice.js';

// Records the microphone on this device, at 16 kHz mono, for speaker grouping. The audio stays in this page's
// memory: it is never uploaded, never saved, and is thrown away after grouping. It runs alongside the browser's
// dictation (which is the browser's own service; see the Voice text).

export const MAX_MINUTES = 45;   // 45 min at 16 kHz in 16-bit is about 86 MB of memory

// A real same-origin file (public/voice-tap.worklet.js), not a blob: or data: URL, so the page's
// Content-Security-Policy (script-src 'self') allows it.
const TAP_URL = '/voice-tap.worklet.js';

// The browser's own noise suppression is on (it lowers steady room noise and hiss); automatic gain is off, because it
// turned the volume up in every pause and so made the background louder on playback. Measured 2026-12-15 on synthetic
// recordings: background about 14 dB lower, voices kept, speaker grouping unchanged (docs/diarization-evaluation.md).
export const MIC_SETTINGS = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false };

/** How loud one block of samples is, 0 to 1, on a scale that moves visibly with normal speech (-60 dB to -10 dB). */
export function loudness(samples) {
  let sum = 0; for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const db = 10 * Math.log10(sum / (samples.length || 1) + 1e-12);
  return Math.max(0, Math.min(1, (db + 60) / 50));
}

/** Start recording. Returns { stop(): Float32Array (16 kHz), pause(), resume(), level() }. Throws a friendly Error if
 *  refused; `error.noMicrophone` means nothing can be recorded at all. `onLost` runs if the microphone is unplugged. */
export async function startLocalRecording(win = globalThis, settings = MIC_SETTINGS, onLost = () => {}) {
  const media = win.navigator?.mediaDevices;
  if (!media?.getUserMedia || !win.AudioContext || !win.AudioWorkletNode) throw new Error('This browser cannot record for speaker grouping. Speaker names can still be tapped by hand.');
  let stream;
  try {
    stream = await media.getUserMedia({ audio: settings });
  } catch (error) {
    const text = error?.name === 'NotFoundError' ? VOICE_ERRORS['audio-capture']
      : error?.name === 'NotReadableError' ? 'Another program is using the microphone. Close it (for example a video call), then try again.'
        : VOICE_ERRORS['not-allowed'];
    throw Object.assign(new Error(text), { noMicrophone: true });
  }
  let ctx;
  try {
    ctx = new win.AudioContext({ sampleRate: 16000 });
    await ctx.audioWorklet.addModule(TAP_URL);
    // Without a working sound system the browser may never answer, so don't wait for ever: dictation goes on without it.
    if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((_, no) => setTimeout(() => no(new Error('sound did not start')), 3000))]);
  } catch {
    stream.getTracks().forEach(t => t.stop()); ctx?.close?.().catch(() => {});   // never leave the microphone on
    throw new Error('This browser could not record for speaker grouping.');
  }
  const source = ctx.createMediaStreamSource(stream);
  const tap = new win.AudioWorkletNode(ctx, 'falcon-tap');
  const chunks = []; let samples = 0, paused = false, level = 0; const limit = MAX_MINUTES * 60 * ctx.sampleRate; const started = win.performance.now();
  tap.port.onmessage = (e) => {
    if (paused) return;
    level = Math.max(loudness(e.data), level * 0.92);   // rises at once, falls softly
    if (samples >= limit) return;
    const f = e.data, q = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) q[i] = Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767)));
    chunks.push(q); samples += q.length;
  };
  source.connect(tap);
  stream.getAudioTracks()[0]?.addEventListener?.('ended', () => onLost());
  const startedAt = Date.now();   // same clock as the dictation lines' times
  return {
    startedAt,
    settings: stream.getAudioTracks()[0]?.getSettings?.() || {},
    elapsedMs: () => win.performance.now() - started,
    sampleRate: ctx.sampleRate,
    level: () => (paused ? 0 : level),
    pause() { paused = true; level = 0; },   // nothing is kept while paused, so the recording has no gap
    resume() { paused = false; },
    async stop() {
      source.disconnect(); tap.port.onmessage = null;
      stream.getTracks().forEach(t => t.stop());
      await ctx.close();
      const out = new Float32Array(samples); let o = 0;
      for (const c of chunks) { for (let i = 0; i < c.length; i++) out[o + i] = c[i] / 32767; o += c.length; }
      chunks.length = 0;
      return { audio: out, sampleRate: ctx.sampleRate, truncated: samples >= limit };
    },
  };
}
