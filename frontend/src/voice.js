// Voice notes use the browser's Web Speech API. The browser turns speech into text with its own service (Chrome
// sends the audio to Google, Edge to Microsoft); only the recognised text reaches this app. Optional speaker grouping
// records separately and stays on this device (voice-recorder.js, speaker-groups.js).
export const VOICE_TOOLTIP = 'Voice works in Chrome and Edge.';

export function speechRecognitionClass(win = globalThis) {
  return win?.SpeechRecognition || win?.webkitSpeechRecognition || null;
}

export function voiceButtonState(win = globalThis) {
  const supported = Boolean(speechRecognitionClass(win));
  return { supported, hidden: !supported, tooltip: supported ? 'Speak your note' : VOICE_TOOLTIP };
}

export function formatTimer(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What went wrong and what to do about it, in plain words. Codes are the browser's own. */
export const VOICE_ERRORS = {
  'not-allowed': 'The microphone is blocked. Click the icon next to the web address, allow the microphone, then try again.',
  'service-not-allowed': 'This browser does not allow speech-to-text here. Try Chrome or Edge, or type your note.',
  'audio-capture': 'No microphone was found. Plug one in or check your sound settings, then try again.',
  network: 'Speech-to-text needs the internet, and the connection was lost. The words so far are kept.',
  'language-not-supported': 'This browser cannot turn English speech into text. Try Chrome or Edge.',
};
const VOICE_STOPPED = 'Voice stopped. The words so far are kept. Press the microphone to go on.';

/** Starts recognition; calls onText(finalText, interimText), and onEnd(finalText) once. Returns stop(), which also has
 *  pause() and resume(). */
export function startDictation(win, { onText, onEnd, onError, onFinal }) {
  const Recognition = speechRecognitionClass(win);
  if (!Recognition) throw Error(VOICE_TOOLTIP);
  const recognition = new Recognition();
  recognition.continuous = true; recognition.interimResults = true; recognition.lang = 'en-US';
  let finalText = '', pending = '', stopped = false, paused = false, running = false, ended = false, startedAt = 0, quickEnds = 0, closing = null;
  const addFinal = (piece) => { const text = piece.trim(); if (!text) return; finalText += (finalText && !finalText.endsWith(' ') ? ' ' : '') + text; onFinal?.(text); };
  const start = () => { recognition.start(); running = true; startedAt = Date.now(); };
  const finish = () => { clearTimeout(closing); if (!ended) { ended = true; onEnd?.(finalText); } };
  recognition.onresult = (event) => {
    if (ended) return;
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const piece = event.results[i][0].transcript;
      if (event.results[i].isFinal) addFinal(piece); else interim += piece;
    }
    pending = interim; quickEnds = 0;
    onText(finalText, interim);
  };
  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted' || stopped) return;
    stopped = true;   // a real error: don't start again by itself
    onError?.(VOICE_ERRORS[event.error] || VOICE_STOPPED);
  };
  // Chrome ends recognition after silence; restart until the coach presses stop.
  recognition.onend = () => {
    running = false;
    if (ended) return;
    if (pending) { addFinal(pending); pending = ''; onText(finalText, ''); }   // words the browser heard but never confirmed are kept
    if (stopped) { finish(); return; }
    if (paused) return;
    quickEnds = Date.now() - startedAt < 400 ? quickEnds + 1 : 0;
    if (quickEnds < 5) { try { start(); return; } catch { /* reported below */ } }
    stopped = true; onError?.(VOICE_STOPPED); finish();
  };
  start();
  const stop = () => { stopped = true; if (running) { recognition.stop(); closing = setTimeout(finish, 3000); } else finish(); };   // some browsers never report the end
  stop.pause = () => { paused = true; if (running) recognition.stop(); };
  stop.resume = () => { paused = false; if (!running && !stopped) { try { start(); } catch { stopped = true; onError?.(VOICE_STOPPED); finish(); } } };   // still closing: onend starts it again
  return stop;
}
