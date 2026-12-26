// "My notes" in the player app: private notes, typed or spoken.
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { dayLabel } from '../homework.js';
import { PLAYER_MODES, readMode, rememberMode, shortcutMode } from '../input-switch.js';
import { InputSwitch } from './InputSwitch';
import { PageState } from './PageState';
import { useDictation } from './useDictation';
import { useLoad, type Api } from './useLoad';

export interface Note { id: number; body: string; updated_at: string }
export type Notify = (message: string, bad?: boolean) => void;

const storage = () => { try { return window.localStorage; } catch { return null; } };   // storage can be blocked
const startMode = () => { const mode = readMode(storage()); return mode === 'voice' ? 'voice' : 'type'; };

export function NoteList({ notes, onDelete }: { notes: Note[]; onDelete: (id: number) => void }) {
  return (
    <ul className="pa-list pa-notes">
      {notes.length ? notes.map(n => (
        <li key={n.id}>
          <div><p>{n.body.split('\n').map((line, i) => <Fragment key={i}>{i > 0 && <br />}{line}</Fragment>)}</p><small>{dayLabel(n.updated_at.slice(0, 10))}</small></div>
          <button type="button" className="pa-x" data-delete-note={n.id} aria-label="Delete note" onClick={() => onDelete(n.id)}>Delete</button>
        </li>
      )) : <li className="pa-empty">No notes yet.</li>}
    </ul>
  );
}

export function NotesPage({ api, notify }: { api: Api; notify: Notify }) {
  const loaded = useLoad<Note[]>(api, '/me/notes');
  const [changed, setChanged] = useState<Note[] | null>(null);   // the list after saving or deleting
  const [text, setText] = useState('');
  const [mode, setMode] = useState(startMode);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const voice = useDictation({
    append: (words, first) => setText(t => [t.trimEnd(), words].filter(Boolean).join(first ? '\n' : ' ')),
    onProblem: message => notify(message, true),
  });

  function choose(next: string) {
    rememberMode(storage(), next);
    if (next === 'type') { voice.stop(); setMode('type'); box.current?.focus(); return; }
    if (voice.recording) voice.stop();
    else if (voice.start()) setMode('voice');
  }

  const ready = loaded.data !== null;
  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => { const next = shortcutMode(e); if (voice.supported && PLAYER_MODES.some(m => m.id === next)) { e.preventDefault(); choose(next!); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  /** Saves or deletes, then shows the list as the server now has it. */
  async function change(action: () => Promise<unknown>, done: string) {
    try { await action(); notify(done); } catch (error) { notify((error as Error).message, true); return false; }
    try { setChanged(await api<Note[]>('/me/notes')); } catch (error) { notify((error as Error).message, true); }
    return true;
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true); voice.drop();
    // Anything typed while the note was being saved stays in the box.
    if (await change(() => api('/me/notes', { body: text }), 'Note saved.')) setText(t => (t.startsWith(text) ? t.slice(text.length).trimStart() : t));
    setSaving(false);
  }
  function remove(id: number) {
    if (window.confirm('Delete this note?')) void change(() => api(`/me/notes/${id}`, undefined, 'DELETE'), 'Note deleted.');
  }

  if (!loaded.data) return <PageState error={loaded.error} />;
  return (
    <section className="pa-card">
      <p className="pa-help">Private notes for yourself. Your coach can't read them, and they are never sent to AI.</p>
      {voice.supported
        ? <InputSwitch current={mode} onChoose={choose} recording={voice.recording} timer={voice.timer} />
        : <p className="pa-help">Voice typing works in Chrome, Edge and Safari. Here you can type.</p>}
      {voice.supported && <p className="pa-help" data-voice-privacy="">Voice typing uses your browser's own service: Chrome sends the sound to Google, Edge to Microsoft. Type to keep it off their servers.</p>}
      <p className="pa-voice-live" data-pa-voice-live="" aria-live="polite" hidden={!voice.status}>{voice.status}</p>
      <form className="pa-note-form" data-note-form="" onSubmit={save}>
        <label className="sr-only" htmlFor="pa-note">New note</label>
        <textarea ref={box} id="pa-note" rows={3} maxLength={5000} placeholder="Write a note… e.g. what to ask in the next 1-on-1" value={text} onChange={e => setText(e.target.value)} />
        <button type="submit" className="pa-btn">Save note</button>
      </form>
      <NoteList notes={changed ?? loaded.data} onDelete={remove} />
    </section>
  );
}
