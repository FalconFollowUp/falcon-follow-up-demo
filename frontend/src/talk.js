// "Talk" in Ask Aivana: ask out loud, hear the answer, ask the next question. One turn at a time: the microphone is off
// while the answer is read, so the app never hears itself. The answer is the same one shown on screen, word for word.
// Nothing is ever changed by voice: an answer that needs a confirmation ends the talk and waits for a tap.
import { startDictation, speechRecognitionClass } from './voice.js';

export const canTalk = (win = globalThis) => Boolean(speechRecognitionClass(win) && win.speechSynthesis && win.SpeechSynthesisUtterance);

/** The written answer as plain words: no source codes, list marks or web addresses. */
export function spokenText(reply = '') {
  return String(reply).replace(/\[?\bS\d+\b\]?(?:\s*,\s*\[?S\d+\]?)*/g, '').replace(/https?:\/\/\S+/g, '').replace(/[*_#`•]+/g, '').replace(/\(\s*\)/g, '')
    .replace(/\s+([.,!?])/g, '$1').replace(/\s+/g, ' ').trim();
}

/** Only voices that run on this device: an online voice would send the answer, with player names, to another company. */
export function deviceVoice(voices) {
  const local = voices.filter(v => v.localService && /^en/i.test(v.lang));
  return local.find(v => /^en[-_]US/i.test(v.lang)) || local[0] || null;
}

async function voicesReady(synth) {
  for (let i = 0; i < 10 && !synth.getVoices().length; i++) await new Promise(r => setTimeout(r, 100));   // Chrome fills the list late
  return synth.getVoices();
}

/**
 * ask(text) -> { reply, needsTap } or null when it failed (the panel shows why).
 * onState(state, text): 'listening' (text = words so far), 'thinking', 'speaking', 'off' (text = why it ended, if any).
 */
export function createTalk({ win = globalThis, ask, onState, silenceMs = 1800, waitMs = 12000 }) {
  let on = false, turn = 0, stopMic = null, timer = null, heard = '', endSpeech = null;

  function quiet() { clearTimeout(timer); const stop = stopMic; stopMic = null; stop?.(); endSpeech?.(); }
  function end(reason = '') { if (!on) return; on = false; turn += 1; quiet(); onState('off', reason); }

  function listen() {
    const mine = turn += 1;
    heard = ''; onState('listening', '');
    const again = (ms, then) => { clearTimeout(timer); timer = setTimeout(then, ms); };
    again(waitMs, () => { if (mine === turn) end('I did not hear a question, so Talk is off.'); });
    try {
      stopMic = startDictation(win, {
        onText: (final, interim) => {
          if (mine !== turn) return;
          heard = `${final} ${interim}`.replace(/\s+/g, ' ').trim();
          if (heard) { onState('listening', heard); again(silenceMs, () => { if (mine === turn) answer(); }); }   // a pause means the question is finished
        },
        onError: (message) => { if (mine === turn) end(message); },
      });
    } catch (error) { end(error.message); }
  }
  async function answer() {
    if (!on || !heard) return;
    const mine = turn += 1, question = heard;
    quiet(); onState('thinking', question);
    const result = await ask(question);
    if (mine !== turn) return;
    if (!result) { end(); return; }
    onState('speaking', '');
    const said = await speak(spokenText(result.reply));
    if (mine !== turn) return;
    if (result.needsTap) { end('Check the card above and tap to confirm. Nothing changes by voice.'); return; }
    if (!said) { end('This device has no voice of its own, so the answer is only shown on screen.'); return; }
    listen();
  }
  /** Reads sentence by sentence (long texts can stop halfway in some browsers). False when no voice on this device can. */
  async function speak(text) {
    const synth = win.speechSynthesis, voice = deviceVoice(await voicesReady(synth)), mine = turn;
    if (!voice) return false;
    for (const part of text.match(/[^.!?]+[.!?]*/g) || []) {
      if (mine !== turn) return true;
      await new Promise(resolve => {
        const u = new win.SpeechSynthesisUtterance(part.trim()); u.voice = voice; u.lang = voice.lang;
        const guard = setTimeout(() => done(), 5000 + part.length * 120);   // some browsers never report the end
        const done = () => { clearTimeout(guard); endSpeech = null; resolve(); };
        endSpeech = () => { synth.cancel(); done(); };
        u.onend = done; u.onerror = done;
        synth.speak(u);
      });
    }
    return true;
  }
  return {
    get on() { return on; },
    start() { if (on) return; on = true; win.speechSynthesis.cancel(); listen(); },
    end,
    sendNow() { if (on && stopMic) answer(); },
    /** Stops the reading and listens for the next question. */
    skip() { if (on && endSpeech) { turn += 1; quiet(); listen(); } },
  };
}
