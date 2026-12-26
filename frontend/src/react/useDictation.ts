// Voice typing for a text box. It uses only the browser's speech recognition (no AI call); the words land in the box,
// so the player reads them before saving.
import { useEffect, useRef, useState } from 'react';
import { formatTimer, startDictation, voiceButtonState } from '../voice.js';

const LISTENING = 'Listening… tap Voice again to stop.';

export function useDictation({ append, onProblem }: { append: (words: string, first: boolean) => void; onProblem: (message: string) => void }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);   // null: not recording
  const [now, setNow] = useState(0);
  const [status, setStatus] = useState('');
  const session = useRef<{ stop: () => void; dropped: boolean } | null>(null);

  /** Stops listening. The last words may still arrive a moment later and are kept. */
  function stop() { session.current?.stop(); setStartedAt(null); }

  /** Stops listening and ignores anything that still arrives (the note was saved, or the page is closing). */
  function drop() {
    if (session.current) { session.current.dropped = true; session.current.stop(); session.current = null; }
    setStartedAt(null); setStatus('');
  }

  function start(): boolean {
    drop();
    const mine = { stop: () => {}, dropped: false };
    let first = true;
    try {
      const end = startDictation(window, {
        onFinal: (words: string) => { if (!mine.dropped && words) { append(words, first); first = false; } },
        onText: (_all: string, hearing: string) => { if (!mine.dropped) setStatus(hearing ? `Hearing: ${hearing}` : LISTENING); },
        onEnd: () => { if (!mine.dropped) { setStartedAt(null); setStatus('Read it over, fix anything, then Save note.'); } },
        onError: (message: string) => { if (!mine.dropped) { onProblem(message); mine.stop(); setStartedAt(null); } },
      });
      let on = true;
      mine.stop = () => { if (on) { on = false; end(); } };   // the browser's recognition is told to stop only once
    } catch (error) { onProblem((error as Error).message); return false; }
    session.current = mine;
    setStartedAt(Date.now()); setNow(Date.now()); setStatus(LISTENING);
    return true;
  }

  useEffect(() => {
    if (startedAt === null) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [startedAt]);
  // Leaving the page turns the microphone off.
  useEffect(() => () => { if (session.current) { session.current.dropped = true; session.current.stop(); } }, []);

  return { supported: voiceButtonState(window).supported, recording: startedAt !== null, timer: formatTimer(startedAt === null ? 0 : Math.max(0, now - startedAt)), status, start, stop, drop };
}
