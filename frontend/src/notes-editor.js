// Home note editor: Type · Pen · Photo · Voice, Recap, replay bar and undo/redo.
import { DEMO, DEMO_READING_OFF, DEMO_RECAP_LINE } from './demo-mode.js';
import { PenPad, renderStrokesUpTo, PEN_COLORS } from './pen-pad.js';
import { resizePhoto, MAX_PHOTOS } from './image-utils.js';
import { voiceButtonState, startDictation, formatTimer } from './voice.js';
import { switchHtml, shortcutMode, readMode, rememberMode, NO_VOICE } from './input-switch.js';
import { HistoryStack, changedWords } from './history-stack.js';
import { speaker, addLine, relabel, labelledText, mmss as lineTime, UNKNOWN, addTimedLine, applyGroups, nameGroup, groupSummary, groupLabel, groupName, moveLine, mergeGroups, plainText, GROUPED, NAMED_GROUP } from './speaker-tags.js';
import { alignLines } from './speaker-groups.js';

export const NOTEBOOK_LABELS = { personal: 'My notes', player_meetings: 'Player meetings', team_strategy: 'Game plan' };
export const NOTEBOOK_HINTS = { personal: 'Private', player_meetings: '1-on-1s and position rooms', team_strategy: 'Game plan and installs' };
const DRAFT_KEY = 'falcon.noteDraft.v1';
const whoAmI = () => globalThis.__falconUser?.id ?? null;
/** Tells the coach what was not sent to Aivana (Settings: keep health and insurance sentences on this computer). */
export const heldBackText = (n) => n ? `${n} sentence${n === 1 ? '' : 's'} about health or insurance ${n === 1 ? 'was' : 'were'} not sent to Aivana.` : '';
export const VOICE_STEPS = ['Record', 'Transcribe', 'Group speakers', 'Assign names', 'Review', 'Save note'];
const esc = (s = '') => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The Recap card shows only what has something in it, and each sentence once: a section with nothing is left out
 * (no "Nothing here"), a key point that repeats an assignment, decision or follow-up is dropped, and the summary
 * keeps only sentences not already shown below. Copy, sources and Game plan sit under More. Display only: the
 * recap itself (made by Aivana or by code) is not changed.
 */
export function recapMarkup(recap, noteText = '') {
  if (!recap) return '';
  const norm = (x) => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/, '');
  const same = (a, b) => Boolean(norm(a)) && norm(a) === norm(b);
  const sentences = (x) => (String(x || '').match(/[^.!?]+[.!?]*/g) || []).map(t => t.trim()).filter(Boolean);
  const from = (x) => recap.sources?.[x] && !same(recap.sources[x], x) ? `<blockquote>${esc(recap.sources[x])}</blockquote>` : '';
  const list = (items) => `<ul>${items.map(x => `<li>${esc(x)}${from(x)}</li>`).join('')}</ul>`;
  const todosData = recap.to_dos || [], decisions = recap.decisions || [], followUps = recap.questions_to_follow_up || [];
  const elsewhere = [...todosData.flatMap(t => [t.task, t.source_text]), ...decisions, ...followUps];
  let keyPoints = (recap.key_points || []).filter(k => !elsewhere.some(x => same(k, x)));
  // A short note whose only "key points" are its own sentences gets one plain line, not a heading and a list.
  const echoOnly = keyPoints.length && !todosData.length && !decisions.length && !followUps.length && noteText && keyPoints.every(k => sentences(noteText).some(t => same(k, t)));
  const echo = echoOnly ? keyPoints.join(' ') : '';
  if (echoOnly) keyPoints = [];
  const shown = [...elsewhere, ...keyPoints];
  const covered = (sentence) => shown.some(x => same(sentence, x) || norm(x).includes(norm(sentence)));
  const sections = keyPoints.length + todosData.length + decisions.length + followUps.length;
  // The summary keeps only what the sections below do not already say; a short note is not read back in full.
  let summary = sentences(recap.summary).filter(t => !covered(t)).join(' ');
  if (sections && same(summary, noteText)) summary = '';
  if (!sections && !summary) summary = recap.summary || echo;
  const todos = `<ul class="recap-todos">${todosData.map((t, n) => `<li><strong>${esc(t.player)}</strong>${t.unknown_name ? ' <span class="badge overdue">unknown name</span>' : ''} · ${esc(t.task)}${t.due_date ? ` <span class="due-chip">Due ${esc(t.due_date)}</span>` : t.due_phrase ? ` <span class="due-chip muted">“${esc(t.due_phrase)}” · set a date</span>` : ''}${t.source_text && !same(t.source_text, t.task) ? `<blockquote>${esc(t.source_text)}</blockquote>` : ''}${t.due_date ? ` <button type="button" class="text-button" data-recap-calendar="${n}">Add to schedule</button>` : ''}</li>`).join('')}</ul>`;
  const hasSources = [...keyPoints, ...decisions, ...followUps].some(from) || todosData.some(t => t.source_text && !same(t.source_text, t.task));
  const named = new Set(todosData.map(t => t.player));
  const extraNames = (recap.players_mentioned || []).filter(p => p.unknown_name || !named.has(p.name));
  const dated = (recap.events || []).map((ev, n) => ({ ev, n })).filter(({ ev }) => ev.draft);
  const more = [
    '<button type="button" class="text-button" data-recap-copy>Copy</button>',
    hasSources ? '<button type="button" class="text-button" data-recap-sources aria-pressed="false">Show sources</button>' : '',
    todosData.length ? '' : '<button type="button" class="text-button" data-recap-manual>Add an assignment by hand</button>',
    recap.notebook && recap.notebook !== 'team_strategy' ? '<button type="button" class="text-button" data-recap-gameplan>Move this note to Game plan</button>' : '',
  ].join('');
  return `<div class="recap-card" aria-live="polite"><div class="recap-head"><h3>✦ Recap</h3><span class="recap-origin">${recap.origin === 'demo' ? 'Demo · made by code' : 'By Aivana · check it before you use it'}</span></div>${recap.held_back ? `<p class="muted" data-held-back>${heldBackText(recap.held_back)} This recap leaves ${recap.held_back === 1 ? 'it' : 'them'} out.</p>` : ''}
    ${summary ? `<p class="recap-summary">${esc(summary)}</p>` : ''}
    ${keyPoints.length ? `<section><h4>Key points</h4>${list(keyPoints)}</section>` : ''}
    ${todosData.length ? `<section><h4>Assignments</h4>${todos}</section>` : ''}
    ${decisions.length ? `<section><h4>Decisions</h4>${list(decisions)}</section>` : ''}
    ${followUps.length ? `<section><h4>Follow-ups</h4>${list(followUps)}</section>` : ''}
    ${extraNames.length ? `<p class="recap-players">Also mentioned: ${extraNames.map(p => `${esc(p.name)}${p.unknown_name ? ' (unknown name)' : ''}`).join(', ')}</p>` : ''}
    ${dated.length ? `<details class="recap-events"><summary>${dated.length} possible date${dated.length === 1 ? '' : 's'} for the schedule</summary><p class="muted">Worked out by code from the note's date. Nothing is added until you press Add to Schedule and save.</p><ul>${dated.map(({ ev, n }) => `<li><strong>${esc(ev.draft.title)}</strong> · ${esc(new Date(ev.draft.start_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}${ev.draft.opponent ? ` · ${ev.draft.home_away === 'away' ? 'Away' : 'Home'}` : ''}<blockquote>${esc(ev.source_text)}</blockquote><button type="button" class="secondary compact" data-recap-event="${n}">Add to Schedule</button></li>`).join('')}</ul></details>` : ''}
    <div class="recap-actions">${todosData.length ? '<button type="button" class="primary compact" data-recap-review>Send homework to review</button>' : ''}${recap.notebook === 'team_strategy' ? '<span class="recap-none">✓ In Game plan</span>' : ''}<details class="recap-more"><summary>More</summary><div class="recap-more-menu">${more}</div></details></div></div>`;
}

/** Highlights uncertain words (and [?]) so the coach can fix them with one tap. */
export function highlightUncertain(text, words) {
  const set = [...new Set(words)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!set.length) return esc(text);
  const pattern = new RegExp(set.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  let out = '', last = 0, n = 0;
  for (const match of text.matchAll(pattern)) {
    out += esc(text.slice(last, match.index)) + `<mark class="uncertain" data-uncertain="${n++}" data-start="${match.index}" data-length="${match[0].length}" tabindex="0" title="Tap to fix">${esc(match[0])}</mark>`;
    last = match.index + match[0].length;
  }
  return out + esc(text.slice(last));
}

export function createNoteEditor(root, ctx) {
  const { api, notify, getMode, onSaved, sendToReview, addToSchedule, onContextChange } = ctx;
  const voice = voiceButtonState(window);
  let note = null; // saved note (server copy)
  let method = 'type', view = 'type', dirty = false, busy = false;
  let draftVersions = [], strokesForReplay = [];
  let photos = []; // {data_url}
  let inkDataUrl = null;
  let transcribed = null; // {text, uncertain_words, warnings, images}
  let cleanup = null; // {original, text, changes, accepted:Set}
  let stopVoice = null, voiceStarted = 0, voiceTimer = null, voiceText = '';
  let recorder = null, pieceStart = null, grouping = false, speakerWorker = null; // speaker grouping on this device
  let typingTimer = null, historyTimer = null;
  const history = new HistoryStack('');
  let replay = { kind: 'versions', items: [], index: -1, playing: null, speed: 1 };
  let diagrams = []; // play diagrams saved to this note (stored in their own table, linked by note_id)
  async function loadDiagrams() {
    diagrams = note ? await api(`/diagrams?note_id=${note.id}`, undefined, 'GET').catch(() => []) : [];
    const el = $('[data-note-diagrams]');
    el.hidden = !diagrams.length;
    el.innerHTML = diagrams.length ? `<strong>Play diagrams in this note · ${diagrams.length}</strong><div class="nd-list">${diagrams.map(d => `<button type="button" data-open-diagram-note="${d.id}" title="Open in Playboard">${d.has_preview ? `<img src="/api/diagrams/${d.id}/preview.png?v=${encodeURIComponent(d.updated_at)}" alt="${esc(d.alt_text || d.title)}">` : ''}<span>${esc(d.title)}</span></button>`).join('')}</div>` : '';
    if (diagrams.length) notify('');
    updateState();
  }

  root.innerHTML = `
  <section class="panel note-editor" aria-labelledby="editor-heading">
    <div class="editor-top"><h2 id="editor-heading">New note</h2>
      <div class="input-switch" role="tablist" aria-label="How do you want to write? Alt+1 to Alt+4" data-input-switch></div>
      </div></div>
    <div class="editor-meta"><label>Title<input id="ne-title" maxlength="160" placeholder="Receivers check-in"></label><label>Date<input id="ne-date" type="date"></label><details class="editor-details"><summary data-meta-summary>My notes · No folder</summary><div class="editor-details-fields"><label>Notebook<select id="ne-notebook">${Object.entries(NOTEBOOK_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label>Folder<select id="ne-folder"><option value="">No folder</option></select></label></div></details></div>
    <div class="editor-toolbar" aria-label="Formatting">
      <span data-type-tools><button type="button" data-format="bold" title="Bold"><b>B</b></button><button type="button" data-format="italic" title="Italic"><i>I</i></button><button type="button" data-format="bullet" title="Bullet list">•</button><button type="button" data-format="check" title="Checklist">☐</button></span>
      <span data-pen-tools hidden><button type="button" data-pen-tool="pen" aria-pressed="true">Pen</button><button type="button" data-pen-tool="eraser" aria-pressed="false">Eraser</button>${Object.entries(PEN_COLORS).map(([k, v]) => `<button type="button" class="swatch" data-pen-color="${k}" aria-label="${k}" aria-pressed="${k === 'black'}" style="--swatch:${v}"></button>`).join('')}<button type="button" data-pen-clear>Clear</button></span>
      <span class="toolbar-gap"></span><span class="undo-redo"><button type="button" data-undo title="Undo (Ctrl+Z)">↶ Undo</button><button type="button" data-redo title="Redo (Ctrl+Y)">↷ Redo</button></span>
    </div>
    <div class="editor-page">
      <div data-pane="type"><label class="sr-only" for="ne-body">Note</label><textarea id="ne-body" class="lined-page" rows="12" maxlength="20000" placeholder="What happened? Who needs homework? Write it like you would on paper…"></textarea></div>
      <div data-pane="pen" hidden><canvas class="pen-canvas" aria-label="Handwriting area. Draw with a finger, mouse or pen."></canvas><div class="pane-actions"><span class="muted">Write with a finger, mouse, Apple Pencil or Surface pen.</span><button type="button" class="secondary compact" data-convert>Convert to text</button></div></div>
      <div data-pane="photo" hidden><label class="photo-drop"><input id="ne-photos" type="file" accept="image/png,image/jpeg" capture="environment" multiple><span>📷 Add photo</span><small>Paper notes, Playboard or a film screenshot · up to ${MAX_PHOTOS} · PNG or JPEG</small></label><div class="photo-strip" id="ne-photo-strip"></div><div class="pane-actions"><span class="muted" id="ne-photo-count"></span><button type="button" class="secondary compact" data-read-photos disabled>Read photos</button></div></div>
      <div data-pane="voice" hidden><div class="voice-box">
        <ol class="voice-steps" data-voice-steps aria-label="Voice steps">${VOICE_STEPS.map((t, n) => `<li data-step="${n}">${t}</li>`).join('')}</ol>
        <div class="voice-row"><button type="button" class="mic-button" data-mic aria-pressed="false"><span class="mic-dot"></span><span data-mic-label>Start talking</span></button><button type="button" class="secondary compact" data-mic-pause hidden>Pause</button><span class="recording" hidden><i></i> <span data-rec-word>Recording</span> <b data-voice-timer>0:00</b><span class="mic-level" data-mic-level aria-hidden="true" hidden><i></i><i></i><i></i><i></i><i></i></span></span></div>
        <p class="mic-hint" data-mic-hint role="status" hidden></p>
        <label class="check-line consent-line" data-consent-row><input type="checkbox" data-group-consent> Everyone being recorded has agreed to it.</label>
        <p class="voice-live" data-voice-live aria-live="polite">Tick the box, then press Start talking. You can pause at any time. When you stop, you check the words before anything is saved.</p>
        <details class="voice-privacy"><summary>How your recording is handled</summary><ul>
          <li><b>Speech-to-text is your browser's own service:</b> Chrome sends the audio to Google, Edge to Microsoft. Aivana never receives audio. For full privacy, type instead.</li>
          <li data-group-opt hidden><b>Speakers are found on this device.</b> The page keeps a copy of the recording in memory so it can tell voices apart and so you can listen back while reviewing. It is never uploaded or saved and is thrown away when you save or discard. How many people spoke is estimated from the voices, labelled Speaker A, B, C…; nothing about anyone's voice is kept. Grouping can be wrong (tested only on synthetic voices), so check the lines. Uses ONNX Runtime Web, Silero VAD and the WeSpeaker CAM++ model (CC BY 4.0, trained on VoxCeleb): <a href="/speaker-models/NOTICE.txt" target="_blank" rel="noopener">credits and licences</a>.</li>
          <li>The note keeps only the text, times and the names you choose.</li></ul></details>
        </div></div>
      <div class="check-panel" data-check hidden></div>
    </div>
    <div class="note-diagrams" data-note-diagrams hidden></div>
    <div class="replay-bar" data-replay hidden>
      <button type="button" data-replay-act="start" aria-label="Go to first">⏮</button><button type="button" data-replay-act="back" aria-label="Step back">◀</button><button type="button" data-replay-act="play" aria-label="Play">▶</button><button type="button" data-replay-act="fwd" aria-label="Step forward">▶▶</button><button type="button" data-replay-act="end" aria-label="Go to latest">⏭</button>
      <input type="range" min="0" max="0" value="0" data-replay-slider aria-label="Replay position"><button type="button" class="speed" data-replay-speed>1×</button><span class="replay-label" data-replay-label></span>
    </div>
    <div class="replay-preview" data-replay-preview hidden></div>
    <div class="editor-footer"><div><button type="button" class="secondary" data-recap>✦ Recap</button><p class="privacy-line">${DEMO ? DEMO_RECAP_LINE : 'Your private note is sent to Aivana only for this recap or when you convert writing to text.'}</p></div><div class="footer-right"><button type="button" class="text-button" data-whiteboard title="Draw players and routes on a football field">✎ Playboard</button><button type="button" class="text-button" data-find-homework hidden>Find homework</button><button type="button" class="text-button danger" data-delete hidden>Delete</button><button type="button" class="primary" data-save>Save note</button></div></div>
    <div data-recap-card></div>
  </section>`;
  const $ = (s) => root.querySelector(s);
  const body = $('#ne-body');
  const pad = new PenPad($('.pen-canvas'), { onChange: () => { dirty = true; inkDataUrl = null; if (!body.value.trim()) method = 'pen'; notify(''); updateState(); loadReplay(); } });
  new ResizeObserver(() => { if (view === 'pen') pad.resize(); }).observe($('.pen-canvas'));

  let storage = null; try { storage = window.localStorage; } catch { /* no storage: the switcher still works */ }
  function renderSwitch() {
    $('[data-input-switch]').innerHTML = switchHtml(view, { voiceSupported: voice.supported, recording: Boolean(stopVoice), timer: formatTimer(stopVoice ? Date.now() - voiceStarted : 0) });
  }
  function setView(next) {
    view = next;
    notify('');
    renderSwitch();
    root.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== next);
    $('[data-type-tools]').hidden = next !== 'type'; $('[data-pen-tools]').hidden = next !== 'pen';
    if (next === 'pen') requestAnimationFrame(() => pad.resize());
    loadReplay();
  }
  function setBody(text, source) {
    body.value = text; history.push(text); dirty = true;
    if (source) recordVersion(source);
    updateState();
  }

  function insertText(text, source) {
    const current = body.value.trimEnd();
    setBody(current ? `${current}\n\n${text}` : text, source);
  }
  async function recordVersion(source) {
    const text = body.value;
    if (note) { try { await api(`/notes/${note.id}/versions`, { body: text, source }); note.version_count = (note.version_count || 0) + 1; } catch { /* the next save keeps the text */ } }
    else { if (draftVersions.at(-1)?.body !== text) draftVersions.push({ body: text, source, created_at: new Date().toISOString() }); if (draftVersions.length > 200) draftVersions.shift(); }
    loadReplay();
  }
  function snapshot() { return { title: $('#ne-title').value.trim(), note_date: $('#ne-date').value, notebook: $('#ne-notebook').value, body: body.value, input_method: method }; }
  function fillFolders(selected = $('#ne-folder').value) {
    const folders = ctx.getFolders?.() || [];
    $('#ne-folder').innerHTML = '<option value="">No folder</option>' + folders.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('');
    $('#ne-folder').value = folders.some(f => String(f.id) === String(selected)) ? String(selected) : '';
  }
  function updateState() {
    const folder = $('#ne-folder'); $('[data-meta-summary]').textContent = `${NOTEBOOK_LABELS[$('#ne-notebook').value] || 'My notes'} · ${folder.selectedOptions[0]?.textContent || 'No folder'}`;
    $('#editor-heading').textContent = note ? (note.title || 'Note') : 'New note';
    $('[data-delete]').hidden = !note;
    $('[data-find-homework]').hidden = !note || $('#ne-notebook').value !== 'player_meetings';
    $('[data-recap]').disabled = busy || !body.value.trim();
    $('[data-save]').disabled = busy;
    $('[data-undo]').disabled = view === 'pen' ? !pad.strokes.length : !history.canUndo;
    $('[data-redo]').disabled = view === 'pen' ? !pad.redoStack.length : !history.canRedo;
    // In the online demo the Recap card carries the one demo label, so the line under the button steps aside once a recap is shown.
    $('.privacy-line').hidden = $('#ne-notebook').value !== 'personal' || (DEMO && Boolean($('[data-recap-card] .recap-card')));
    onContextChange?.(note ? { page: 'note', selected_id: note.id } : { page: 'home', selected_id: null });
  }

  // ---------- Type ----------
  body.addEventListener('input', () => {
    dirty = true; if (body.value.trim()) notify(''); updateState();
    clearTimeout(historyTimer); historyTimer = setTimeout(() => { history.push(body.value); updateState(); }, 400);
    clearTimeout(typingTimer); typingTimer = setTimeout(() => recordVersion('typing'), 3000);
  });
  root.addEventListener('input', e => { if (e.target.matches('#ne-title,#ne-date,#ne-notebook')) { dirty = true; updateState(); } });
  root.addEventListener('change', async e => {
    if (e.target.id === 'ne-notebook' || e.target.id === 'ne-folder') updateState();
    if (e.target.id === 'ne-folder' && note) {  // moving changes only the folder; nothing else about the note
      try { note = { ...note, ...(await api(`/notes/${note.id}/move`, { folder_id: e.target.value ? Number(e.target.value) : null })) }; notify(e.target.value ? 'Note moved.' : 'Note moved to No folder.'); onSaved?.(note); }
      catch (error) { notify(error.message, true); fillFolders(note.folder_id ?? ''); }
    }
  });
  $('[data-type-tools]').addEventListener('click', e => {
    const kind = e.target.closest('[data-format]')?.dataset.format; if (!kind) return;
    const { selectionStart: a, selectionEnd: b, value } = body;
    const chosen = value.slice(a, b);
    let next, caret;
    if (kind === 'bold' || kind === 'italic') { const mark = kind === 'bold' ? '**' : '_'; next = value.slice(0, a) + mark + (chosen || 'text') + mark + value.slice(b); caret = a + mark.length + (chosen || 'text').length + mark.length; }
    else { const prefix = kind === 'bullet' ? '• ' : '☐ '; const lineStart = value.lastIndexOf('\n', a - 1) + 1; next = value.slice(0, lineStart) + prefix + value.slice(lineStart); caret = b + prefix.length; }
    setBody(next); body.focus(); body.setSelectionRange(caret, caret);
  });
  body.addEventListener('keydown', e => {
    if (e.key === 'Enter') { // continue bullets / checklists
      const lineStart = body.value.lastIndexOf('\n', body.selectionStart - 1) + 1;
      const prefix = body.value.slice(lineStart).match(/^(• |☐ |☑ )/)?.[1];
      if (prefix) { e.preventDefault(); const p = prefix === '☑ ' ? '☐ ' : prefix; const pos = body.selectionStart; setBody(body.value.slice(0, pos) + '\n' + p + body.value.slice(body.selectionEnd)); body.setSelectionRange(pos + 1 + p.length, pos + 1 + p.length); }
    }
  });
  body.addEventListener('click', () => { // tap a checkbox to tick it
    const pos = body.selectionStart; const lineStart = body.value.lastIndexOf('\n', pos - 1) + 1;
    if (pos - lineStart <= 1 && /^[☐☑]/.test(body.value.slice(lineStart))) { const ch = body.value[lineStart] === '☐' ? '☑' : '☐'; setBody(body.value.slice(0, lineStart) + ch + body.value.slice(lineStart + 1)); body.setSelectionRange(pos, pos); }
  });

  // ---------- Undo / redo ----------
  function undo() { if (view === 'pen') pad.undo(); else { clearTimeout(historyTimer); history.push(body.value); body.value = history.undo(); dirty = true; } updateState(); }
  function redo() { if (view === 'pen') pad.redo(); else { body.value = history.redo(); dirty = true; } updateState(); }
  $('[data-undo]').addEventListener('click', undo); $('[data-redo]').addEventListener('click', redo);
  root.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.target.matches('input')) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
  });

  // ---------- Pen ----------
  $('[data-pen-tools]').addEventListener('click', e => {
    const tool = e.target.closest('[data-pen-tool]'); const color = e.target.closest('[data-pen-color]');
    if (tool) { pad.tool = tool.dataset.penTool; root.querySelectorAll('[data-pen-tool]').forEach(b => b.setAttribute('aria-pressed', String(b === tool))); }
    if (color) { pad.color = color.dataset.penColor; pad.tool = 'pen'; root.querySelectorAll('[data-pen-color]').forEach(b => b.setAttribute('aria-pressed', String(b === color))); root.querySelectorAll('[data-pen-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.penTool === 'pen'))); }
    if (e.target.closest('[data-pen-clear]')) pad.clear();
    updateState();
  });
  $('[data-convert]').addEventListener('click', async () => {
    if (pad.empty) { notify('Write something first.', true); return; }
    inkDataUrl = pad.toPNG();
    await transcribe([inkDataUrl], 'pen');
  });

  // ---------- Photo ----------
  function renderPhotos() {
    $('#ne-photo-strip').innerHTML = photos.map((p, n) => `<figure><img src="${p.data_url}" alt="Photo ${n + 1}"><button type="button" class="icon-button" data-remove-photo="${n}" aria-label="Remove photo ${n + 1}">×</button></figure>`).join('');
    $('#ne-photo-count').textContent = photos.length ? `${photos.length} of ${MAX_PHOTOS} photos` : '';
    $('[data-read-photos]').disabled = !photos.length || busy;
  }
  $('#ne-photos').addEventListener('change', async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const file of files) {
      if (photos.length >= MAX_PHOTOS) { notify(`Up to ${MAX_PHOTOS} photos per note.`, true); break; }
      try { photos.push({ data_url: await resizePhoto(file) }); dirty = true; } catch (error) { notify(error.message, true); }
    }
    renderPhotos();
  });
  $('#ne-photo-strip').addEventListener('click', e => { const b = e.target.closest('[data-remove-photo]'); if (b) { photos.splice(Number(b.dataset.removePhoto), 1); renderPhotos(); } });
  $('[data-read-photos]').addEventListener('click', () => transcribe(photos.map(p => p.data_url), 'photo'));

  // ---------- Transcribe check (pen + photo) ----------
  async function transcribe(images, from) {
    const check = $('[data-check]'); check.hidden = false;
    if (DEMO) { check.innerHTML = `<p class="check-off" role="status">${esc(DEMO_READING_OFF[from])}</p><button type="button" class="text-button" data-close-check>Close</button>`; return; }
    busy = true; updateState();
    check.innerHTML = '<p class="loading">Reading your writing…</p>';
    try {
      const result = await api('/notes/transcribe', { images, mode: getMode() });
      transcribed = { ...result, images, from };
      renderCheck();
    } catch (error) { check.innerHTML = `<p class="check-error">${esc(error.message)}</p><button type="button" class="text-button" data-close-check>Close</button>`; }
    finally { busy = false; updateState(); }
  }
  function renderCheck() {
    const t = transcribed; const check = $('[data-check]');
    check.innerHTML = `<div class="check-head"><h3>Check the text</h3><span class="muted">${t.uncertain_words.length ? `${t.uncertain_words.length} word${t.uncertain_words.length === 1 ? '' : 's'} to check, marked in yellow. Tap one to fix it.` : 'Looks clear. Fix anything you like.'}</span></div>
      <div class="check-grid"><div class="check-images">${t.images.map((src, n) => `<img src="${src}" alt="${t.from === 'pen' ? 'Your handwriting' : `Photo ${n + 1}`}">`).join('')}</div>
      <div class="check-text"><div class="check-highlight" data-check-highlight>${highlightUncertain(t.text, t.uncertain_words)}</div><label class="sr-only" for="ne-check-text">Text</label><textarea id="ne-check-text" rows="8">${esc(t.text)}</textarea>${t.warnings.length ? `<ul class="check-warnings">${t.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</div></div>
      <div class="pane-actions"><button type="button" class="text-button" data-close-check>Cancel</button><button type="button" class="secondary compact" data-use-text>Use this text</button></div>`;
  }
  $('[data-check]').addEventListener('click', e => {
    const mark = e.target.closest('[data-uncertain]');
    if (mark) { const area = $('#ne-check-text'); const start = Number(mark.dataset.start); area.focus(); area.setSelectionRange(start, start + Number(mark.dataset.length)); return; }
    if (e.target.closest('[data-close-check]')) { $('[data-check]').hidden = true; transcribed = null; return; }
    if (e.target.closest('[data-use-text]')) {
      const text = $('#ne-check-text').value.trim();
      if (!text) { notify('There is no text to add.', true); return; }
      method = transcribed.from; strokesForReplay = method === 'pen' ? pad.serialize() : strokesForReplay;
      insertText(text, 'convert');
      $('[data-check]').hidden = true; transcribed = null; setView('type');
      notify(`Text added. ${method === 'pen' ? 'Your drawing' : 'The photos'} will be saved with the note.`);
    }
  });
  $('[data-check]').addEventListener('input', e => { if (e.target.id === 'ne-check-text' && transcribed) { transcribed.text = e.target.value; $('[data-check-highlight]').innerHTML = highlightUncertain(transcribed.text, transcribed.uncertain_words); } });

  // ---------- Voice: optional speaker tags set by the coach ----------
  const currentWho = null; let lines = [], noteSegments = [], playback = null;   // playback: blob URL of this recording, in memory only
  // Everyone the coach can give a voice group or a line to: Coach, every player, Other, and names typed in.
  let customNames = [], typingFor = null;
  const people = () => [speaker('Coach'), ...(ctx.players || []).map(p => speaker(p.name, p.id)), ...customNames.map(n => speaker(n)), speaker('Other')];
  function dropPlayback() { if (playback) URL.revokeObjectURL(playback); playback = null; }
  /** 16 kHz samples -> a WAV blob URL, so the coach can listen back while reviewing. Lives only in this page. */
  function keepPlayback(audio, rate = 16000) {
    dropPlayback();
    // One steady volume for the whole recording (never above +20 dB), so a quiet microphone is easy to hear back.
    // It changes nothing between loud and soft parts, so it adds no noise and keeps quieter speakers as they were.
    let peak = 0; for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]));
    const gain = peak > 0 ? Math.min(10, 0.9 / peak) : 1;
    const data = new DataView(new ArrayBuffer(44 + audio.length * 2)), put = (o, t) => [...t].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
    put(0, 'RIFF'); data.setUint32(4, 36 + audio.length * 2, true); put(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
    data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true); put(36, 'data'); data.setUint32(40, audio.length * 2, true);
    for (let i = 0; i < audio.length; i++) data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, audio[i] * Math.max(1, gain))) * 32767, true);
    playback = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }));
  }
  function setStep(n) { root.querySelectorAll('[data-voice-steps] li').forEach(li => { const k = Number(li.dataset.step); li.classList.toggle('done', k < n); li.classList.toggle('now', k === n); if (k === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); }); }
  function renderLines() {
    const check = $('[data-check]'); check.hidden = false;
    const who = new Set(lines.map(l => l.speaker_label).filter(l => l !== UNKNOWN));
    const groups = groupSummary(lines), anyGrouped = lines.some(l => l.source === GROUPED || l.source === NAMED_GROUP);
    setStep(groups.length ? (groups.every(g => g.name) ? 4 : 3) : 4);
    const list = people();
    const head = anyGrouped
      ? `${lines.length} lines · ${groups.length} speaker${groups.length === 1 ? '' : 's'} (estimated from the voices; check the lines)`
      : `${lines.length} lines · ${who.size} speaker${who.size === 1 ? '' : 's'}`;
    // Where the speaker labels came from, said once for the whole transcript instead of under every line.
    const origin = anyGrouped ? `grouped on this device${lines.some(l => l.source === NAMED_GROUP) ? ' · named by coach' : ''}` : 'tagged by coach';
    const groupOpt = (g, selected) => { const n = groupName(lines, g); return `<option value="g:${g}" ${selected ? 'selected' : ''}>${esc(groupLabel(g))}${n ? ` (${esc(n.label)})` : ''}</option>`; };
    const naming = groups.length ? `<div class="group-names" data-group-names><h4>Who is each speaker?</h4>${groups.map(g => `<div class="group-name"><span><b>${esc(groupLabel(g.group))}</b> · ${g.lines} line${g.lines === 1 ? '' : 's'} · <q>${esc(g.sample)}</q></span>
        <span class="group-controls"><select data-name-group="${g.group}" aria-label="Name for ${esc(groupLabel(g.group))}"><option value="">${esc(groupLabel(g.group))} (not named)</option>${list.map((w, n) => `<option value="${n}" ${g.name === w.label ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}<option value="type" ${typingFor === g.group ? 'selected' : ''}>Type a name…</option></select>
        ${typingFor === g.group ? `<input type="text" maxlength="40" data-type-name="${g.group}" aria-label="Name for ${esc(groupLabel(g.group))}" placeholder="Name, then Enter">` : ''}
        ${groups.length > 1 ? `<details class="merge-toggle"><summary>Merge</summary><select data-merge-group="${g.group}" aria-label="Merge ${esc(groupLabel(g.group))} into another speaker"><option value="">Same person as…</option>${groups.filter(o => o.group !== g.group).map(o => groupOpt(o.group, false)).join('')}</select></details>` : ''}</span></div>`).join('')}</div>` : '';
    const player = playback ? `<div class="voice-playback"><audio controls preload="metadata" src="${playback}" data-playback aria-label="Your recording (only on this device)"></audio><small class="muted">Only on this device; thrown away when you save or discard.</small></div>` : '';
    check.innerHTML = `<div class="check-head"><h3>Review the transcript</h3><span class="muted">${head} · <span class="tag-src">${origin}</span></span></div>${player}${naming}
      <ol class="speaker-lines">${lines.map((l, i) => {
        const inGroup = (l.source === GROUPED || l.source === NAMED_GROUP) && l.group !== null && l.group !== undefined;
        return `<li><span class="line-time">${lineTime(l.start_ms)}</span><select data-line-who="${i}" aria-label="Speaker of line ${i + 1}">${groups.length ? `<optgroup label="Speakers found">${groups.map(g => groupOpt(g.group, inGroup && l.group === g.group)).join('')}</optgroup><optgroup label="People">` : ''}${[...list, speaker(UNKNOWN)].map((w, n) => `<option value="w:${n}" ${!inGroup && w.label === l.speaker_label ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}${groups.length ? '</optgroup>' : ''}</select><span class="line-text" data-line-text="${i}" contenteditable="true" role="textbox" aria-label="Text of line ${i + 1}" spellcheck="true" title="Edit the words">${esc(l.text)}</span><span class="line-acts">${playback ? `<button type="button" class="text-button" data-line-play="${i}" aria-label="Listen to line ${i + 1}">▶</button>` : ''}</span>${l.mixed ? '<small class="line-warn"><b>May hold two speakers: check it</b></small>' : ''}</li>`;
      }).join('')}</ol>
      <div class="pane-actions"><details class="more-actions"><summary>More</summary><button type="button" class="text-button" data-lines-plain>Use without speaker labels</button><button type="button" class="text-button" data-lines-cancel>Discard</button></details><button type="button" class="secondary compact" data-lines-use>Use transcript</button><button type="button" class="primary compact" data-lines-recap>Use and make a Recap</button></div>`;
    // One transcript on screen: the live paragraph above gives way to the lines, and no recording label is left.
    if (!recordingOn()) { $('.recording').hidden = true; $('[data-voice-live]').textContent = `Recorded ${$('[data-voice-timer]').textContent}. Check the lines below.`; }
    check.querySelector('[data-type-name]')?.focus();
  }
  $('[data-check]').addEventListener('click', e => {
    const pl = e.target.closest('[data-line-play]');
    if (pl) { const a = $('[data-playback]'), l = lines[Number(pl.dataset.linePlay)]; if (a && l) { a.currentTime = Math.max(0, l.start_ms / 1000 - 0.2); a.play().catch(() => {}); const end = (l.end_ms ?? l.start_ms + 4000) / 1000 + 0.3; a.ontimeupdate = () => { if (a.currentTime >= end) { a.pause(); a.ontimeupdate = null; } }; } }
    if (e.target.closest('[data-lines-cancel]')) { lines = []; dropPlayback(); $('[data-check]').hidden = true; setStep(-1); }
    if (e.target.closest('[data-lines-plain]')) { const text = plainText(lines); lines = []; dropPlayback(); setStep(5); if (text) cleanTranscript(text); else $('[data-check]').hidden = true; }
    const withRecap = e.target.closest('[data-lines-recap]');
    if (withRecap || e.target.closest('[data-lines-use]')) {
      lines = lines.filter(l => l.text);
      if (!lines.length) { notify('The transcript is empty.', true); return; }
      method = 'voice'; noteSegments = [...noteSegments, ...lines];
      insertText(labelledText(lines), 'convert'); lines = []; dropPlayback(); $('[data-check]').hidden = true; setStep(5); setView('type');
      if (withRecap) { $('[data-recap]').click(); return; }   // Recap saves the note first
      notify('Transcript added with speaker names. Press Save note to keep it. Recap treats lines spoken by a player as that player\'s own words.');
    }
  });
  $('[data-check]').addEventListener('change', e => {
    const g = e.target.closest('[data-name-group]');
    if (g) {
      const group = Number(g.dataset.nameGroup);
      if (g.value === 'type') { typingFor = group; renderLines(); return; }
      typingFor = null; lines = nameGroup(lines, group, g.value === '' ? null : people()[Number(g.value)]); renderLines(); return;
    }
    const t = e.target.closest('[data-type-name]');
    if (t) {
      const name = t.value.trim().slice(0, 40); typingFor = null;
      if (name) { if (!customNames.includes(name)) customNames.push(name); lines = nameGroup(lines, Number(t.dataset.typeName), speaker(name)); }
      renderLines(); return;
    }
    const m = e.target.closest('[data-merge-group]');
    if (m && m.value) { lines = mergeGroups(lines, Number(m.dataset.mergeGroup), Number(m.value.slice(2))); renderLines(); notify('Speakers merged: their lines now share one name.'); return; }
    const s = e.target.closest('[data-line-who]'); if (!s || s.value === '') return;
    const i = Number(s.dataset.lineWho);
    if (s.value.startsWith('g:')) { lines = moveLine(lines, i, Number(s.value.slice(2))); renderLines(); return; }
    const all = [...people(), speaker(UNKNOWN)];
    lines = relabel(lines, i, all[Number(s.value.slice(2))]).map((l, n) => n === i ? { ...l, source: 'coach_tag', mixed: false } : l); renderLines();
  });

  // ---------- Speaker grouping on this device (see speaker-groups.js) ----------
  // Record -> Transcribe -> Group speakers -> Assign names -> Review -> Save note. Grouping runs when the coach ticks
  // the consent box for this recording; without it (or when grouping fails) the words are kept as ordinary text.
  const groupBox = { hidden: false };   // speaker grouping (and listening back) need these browser features
  groupBox.hidden = !(voice.supported && window.AudioWorkletNode && window.Worker && navigator.mediaDevices?.getUserMedia);
  $('[data-check]').addEventListener('input', e => {
    const t = e.target.closest('[data-line-text]'); if (!t) return;
    const i = Number(t.dataset.lineText); if (lines[i]) lines[i] = { ...lines[i], text: t.textContent.replace(/\s+/g, ' ').trim() };
  });
  $('[data-check]').addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('[data-line-text]')) { e.preventDefault(); e.target.blur(); return; } if (e.key === 'Enter' && e.target.matches('[data-type-name]')) { e.preventDefault(); e.target.blur(); } });
  root.querySelector('[data-group-opt]').hidden = groupBox.hidden;
  function groupingWanted() { return !groupBox.hidden; }
  async function finishGrouping() {
    const rec = recorder, run = voiceRun; recorder = null; grouping = false;
    const check = $('[data-check]'); check.hidden = false;
    // Grouping did not work: keep the words as ordinary speech-to-text (hand tags, if any, stay for review).
    const fallback = (text) => {
      const tagged = lines.some(l => l.source === 'coach_tag');
      if (tagged) { lines = lines.map(l => (l.source === GROUPED ? { ...l, group: null } : l)); renderLines(); }
      else { const words = plainText(lines) || voiceText.trim(); lines = []; if (words) cleanTranscript(words); else check.hidden = true; }
      if (voiceError || text) notify(voiceError || text, true);   // the real cause (a blocked microphone) is never hidden by "No speech was heard"
    };
    if (!rec) { fallback(); return; }
    let audio, truncated;
    try { ({ audio, truncated } = await rec.stop()); if (run !== voiceRun) return; keepPlayback(audio); } catch { fallback('The recording could not be read, so speakers were not grouped. Tag them by hand below.'); return; }
    if (!lines.length) { fallback(voiceText.trim() ? '' : 'No speech was heard.'); return; }
    if (audio.length < 16000 * 3) { fallback('Too short to tell voices apart (under 3 seconds), so the words were added without speakers.'); return; }
    setStep(2);
    check.innerHTML = '<div class="group-progress" role="status" aria-live="polite"><p data-group-step>Grouping speakers on this device…</p><progress data-group-bar max="1" value="0"></progress><button type="button" class="text-button" data-group-cancel>Skip grouping</button></div>';
    speakerWorker ||= new Worker(new URL('./speaker-worker.js', import.meta.url), { type: 'module' });
    const result = await new Promise(resolve => {
      const done = (value) => { speakerWorker.onmessage = null; check.querySelector('[data-group-cancel]')?.removeEventListener('click', skip); resolve(value); };
      const skip = () => { speakerWorker.terminate(); speakerWorker = null; done({ type: 'skipped' }); };
      check.querySelector('[data-group-cancel]').addEventListener('click', skip);
      speakerWorker.onerror = () => done({ type: 'error' });
      speakerWorker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') { const s = check.querySelector('[data-group-step]'), b = check.querySelector('[data-group-bar]'); if (s) s.textContent = `${m.step}…`; if (b) b.value = m.fraction || 0; return; }
        done(m);
      };
      const copy = audio.slice();   // the page keeps `audio` for listening back
      speakerWorker.postMessage({ audio: copy }, [copy.buffer]);
    });
    if (run !== voiceRun) return;   // another note was opened meanwhile
    if (result.type === 'done' && result.segments.length) {
      lines = applyGroups(alignLines(lines, result.segments));
      renderLines();
      notify(voiceError || `${result.speakers} speaker${result.speakers === 1 ? '' : 's'} found. Name each one, then check the lines.${truncated ? ' Only the first 45 minutes could be grouped and played back.' : ''}`, Boolean(voiceError));
    } else if (result.type === 'done') fallback('No voices could be grouped, so the words were added without speakers.');
    else if (result.type === 'skipped') fallback();
    else fallback(result.missing ? 'Speaker grouping is not set up on this server yet, so the words were added without speakers.' : 'Speaker grouping did not finish on this device, so the words were added without speakers.');
  }

  // ---------- Voice ----------
  let voiceRun = 0, voiceError = '', pausedAt = 0, heardAnything = false, quietSince = 0, wakeLock = null;
  const recordingOn = () => Boolean(stopVoice);
  // Phones: keep the screen on while recording, or the phone locks and the recording stops. Not every browser can.
  async function keepScreenOn(on) {
    try {
      if (!on) { const lock = wakeLock; wakeLock = null; await lock?.release(); return; }
      const lock = await navigator.wakeLock?.request('screen');
      if (recordingOn()) wakeLock = lock; else await lock?.release();
    } catch { /* not allowed: recording still works */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && recordingOn()) keepScreenOn(true); });
  window.addEventListener('beforeunload', e => { if (recordingOn() || lines.length) { e.preventDefault(); e.returnValue = ''; } });
  function micHint(text) { const el = $('[data-mic-hint]'); el.hidden = !text; if (el.textContent !== text) el.textContent = text; }
  function stopRecording() {
    const stop = stopVoice; stopVoice = null; stop?.(); clearInterval(voiceTimer); pausedAt = 0; keepScreenOn(false); micHint('');
    $('[data-mic]').setAttribute('aria-pressed', 'false'); $('[data-mic-label]').textContent = 'Start talking'; $('[data-mic-pause]').hidden = true; $('.recording').hidden = true; $('[data-consent-row]').hidden = false; renderSwitch();
  }
  function togglePause() {
    if (!stopVoice) return;
    if (pausedAt) { voiceStarted += Date.now() - pausedAt; pausedAt = 0; quietSince = Date.now(); recorder?.resume(); stopVoice.resume(); }   // the clock skips the pause, like the recording
    else { pausedAt = Date.now(); stopVoice.pause(); recorder?.pause(); micHint(''); }
    $('[data-mic-pause]').textContent = pausedAt ? 'Resume' : 'Pause'; $('[data-rec-word]').textContent = pausedAt ? 'Paused' : 'Recording'; $('.recording').classList.toggle('paused', Boolean(pausedAt));
  }
  $('[data-mic-pause]').addEventListener('click', togglePause);
  /** Moving bars show the microphone hears you; after 5 quiet seconds at the start, say so before a whole meeting is lost. */
  function showLevel() {
    const bars = $('[data-mic-level]'); bars.hidden = !recorder; if (!recorder) return;
    const level = recorder.level(), lit = Math.round(level * 5);
    [...bars.children].forEach((bar, n) => bar.classList.toggle('on', n < lit));
    if (pausedAt) return;
    if (level > 0.25) { heardAnything = true; micHint(''); }
    else if (!heardAnything && Date.now() - quietSince > 5000) micHint('I can\'t hear you yet. Move closer, or check that the right microphone is chosen and not muted.');
  }
  function tick() {
    if (!root.offsetParent) { voiceError = 'Recording stopped because you left the note. Your words are waiting there to be checked.'; stopRecording(); notify(voiceError, true); return; }
    showLevel();
    const t = formatTimer((pausedAt || Date.now()) - voiceStarted); $('[data-voice-timer]').textContent = t;
    const label = root.querySelector('.input-mode.recording .im-label'); if (label) label.textContent = t;
  }
  // The Voice button in the switcher: one tap starts recording (red, with a timer), the next tap stops it.
  function chooseInput(mode) {
    rememberMode(storage, mode);
    if (mode === 'voice') {
      if (!voice.supported) { notify(NO_VOICE, true); return; }
      if (stopVoice) { stopRecording(); return; }
      setView('voice');
      if (!$('[data-group-consent]').checked) { setStep(0); $('[data-group-consent]').focus(); return; }   // consent first, then Start talking
      $('[data-mic]').click(); return;
    }
    if (stopVoice) stopRecording();
    setView(mode);
  }
  $('[data-mic]').addEventListener('click', async () => {
    if (stopVoice) { stopRecording(); return; }
    if (!$('[data-group-consent]').checked) { notify('Tick "Everyone being recorded has agreed to it" first.', true); $('[data-group-consent]').focus(); return; }
    $('[data-group-consent]').checked = false;   // asked again for every recording
    const run = voiceRun += 1;
    dropPlayback(); voiceText = ''; voiceError = ''; heardAnything = false; lines = []; pieceStart = null; $('[data-check]').hidden = true; setStep(0);
    grouping = groupingWanted(); $('[data-mic]').disabled = true; $('[data-voice-live]').textContent = 'Starting the microphone… If your browser asks, choose Allow.';
    if (grouping) {   // start the local recording first, so its clock and the line times agree
      try { recorder = await (await import('./voice-recorder.js')).startLocalRecording(window, undefined, () => { if (stopVoice) { voiceError = 'The microphone was disconnected. The words so far are kept.'; stopRecording(); } }); }
      catch (error) {
        grouping = false; recorder = null;
        if (error.noMicrophone) { $('[data-mic]').disabled = false; $('[data-voice-live]').textContent = 'Nothing was recorded.'; notify(error.message, true); return; }
        notify(`${error.message} Recording continues without speaker grouping.`, true);
      }
    }
    $('[data-mic]').disabled = false;
    if (run !== voiceRun) { recorder?.stop(); recorder = null; return; }   // another note was opened while the browser asked
    $('[data-voice-live]').textContent = 'Listening…';
    try {
      stopVoice = startDictation(window, {
        onText: (final, interim) => {
          if (run !== voiceRun) return;
          voiceText = final; heardAnything = true; micHint('');
          if (interim && pieceStart === null) pieceStart = Date.now() - voiceStarted; $('[data-voice-live]').innerHTML = `${esc(final)} <span class="interim">${esc(interim)}</span>`;
        },
        onFinal: (piece) => {
          if (run !== voiceRun) return;
          const now = (pausedAt || Date.now()) - voiceStarted;
          lines = grouping ? addTimedLine(lines, currentWho, piece, Math.min(pieceStart ?? Math.max(0, now - 2000), now), now) : addLine(lines, currentWho, piece, now);
          pieceStart = null;
        },
        onEnd: (final) => {
          if (run !== voiceRun) return;
          if (stopVoice) stopRecording();
          voiceText = final || voiceText; setStep(1);
          if (!lines.length) $('[data-voice-live]').textContent = voiceText.trim() || 'No words were heard.';
          if (grouping) { finishGrouping(); return; }
          if (lines.length) renderLines(); else if (voiceText.trim()) cleanTranscript(voiceText.trim());
          if (voiceError) notify(voiceError, true);
        },
        onError: (message) => { if (run !== voiceRun) return; voiceError = message; notify(message, true); stopRecording(); },
      });
    } catch (error) { notify(error.message, true); recorder?.stop(); recorder = null; return; }
    voiceStarted = recorder?.startedAt ?? Date.now(); quietSince = Date.now(); $('.recording').hidden = false; $('.recording').classList.remove('paused'); $('[data-rec-word]').textContent = 'Recording';
    $('[data-mic]').setAttribute('aria-pressed', 'true'); $('[data-mic-label]').textContent = 'Stop'; $('[data-consent-row]').hidden = true; $('[data-mic-pause]').hidden = false; $('[data-mic-pause]').textContent = 'Pause';
    voiceTimer = setInterval(tick, 120); keepScreenOn(true);
    renderSwitch();
  });
  async function cleanTranscript(text) {
    method = 'voice';
    insertText(text, 'convert');
    setView('type');   // show the coach the words that were just added
    const check = $('[data-check]'); check.hidden = false; check.innerHTML = `<p class="loading">${getMode() === 'demo' ? 'Tidying punctuation, jersey numbers and names (by code, no AI)…' : 'Aivana is tidying punctuation, jersey numbers and names…'}</p>`;
    try {
      const result = await api('/notes/clean-transcript', { text, mode: getMode() });
      if (!result.changes.length || result.text === text) { check.hidden = true; if (!voiceError) notify(`Voice note added. No fixes needed. ${heldBackText(result.held_back)}`.trim()); return; }   // why it stopped matters more
      cleanup = { ...result, accepted: new Set(result.changes.map((_, n) => n)) };
      renderCleanup();
    } catch (error) { check.innerHTML = `<p class="check-error">${esc(error.message)} Your words were added as spoken.</p><button type="button" class="text-button" data-close-clean>Close</button>`; }
  }
  function applyChanges(original, changes, accepted) {
    let out = original;
    changes.forEach((c, n) => { if (accepted.has(n) && c.before && out.includes(c.before)) out = out.replace(c.before, c.after); });
    if (accepted.size === changes.length) return cleanup.text; // all accepted: use Aivana's full clean text
    changes.forEach((c, n) => { if (accepted.has(n) && !c.before) out += c.after; });
    return out;
  }
  function renderCleanup() {
    const c = cleanup;
    $('[data-check]').innerHTML = `<div class="check-head"><h3>Suggested fixes</h3><span class="muted">${c.origin === 'demo' ? 'Demo · fixed by code' : 'By Aivana'} · keep or undo each one</span></div><ul class="fix-list">${c.changes.map((ch, n) => `<li><label><input type="checkbox" data-fix="${n}" ${c.accepted.has(n) ? 'checked' : ''}> <del>${esc(ch.before || '∅')}</del> → <ins>${esc(ch.after)}</ins> <small>${esc(ch.reason)}</small></label></li>`).join('')}</ul><p class="fix-preview">${esc(applyChanges(c.original, c.changes, c.accepted))}</p><div class="pane-actions"><button type="button" class="text-button" data-close-clean>Keep my words</button><button type="button" class="secondary compact" data-apply-clean>Use fixed text</button></div>`;
  }
  $('[data-check]').addEventListener('change', e => { const box = e.target.closest('[data-fix]'); if (box && cleanup) { const n = Number(box.dataset.fix); box.checked ? cleanup.accepted.add(n) : cleanup.accepted.delete(n); renderCleanup(); } });
  $('[data-check]').addEventListener('click', e => {
    if (e.target.closest('[data-close-clean]')) { $('[data-check]').hidden = true; cleanup = null; setView('type'); }
    if (e.target.closest('[data-apply-clean]') && cleanup) {
      const fixed = applyChanges(cleanup.original, cleanup.changes, cleanup.accepted);
      const idx = body.value.lastIndexOf(cleanup.original);
      setBody(idx >= 0 ? body.value.slice(0, idx) + fixed + body.value.slice(idx + cleanup.original.length) : body.value, 'aivana_fix');
      $('[data-check]').hidden = true; cleanup = null; setView('type'); notify('Fixes applied. Undo brings your words back.');
    }
  });

  // ---------- Save / delete / recap ----------
  /** A note has content if it has text, pen ink, a photo or at least one saved play diagram. */
  const hasContent = () => Boolean(body.value.trim()) || !pad.empty || photos.length > 0 || diagrams.length > 0;
  async function save({ quiet = false, allowEmpty = false } = {}) {
    const data = snapshot();
    if (!allowEmpty && !hasContent()) { notify('Add text, a drawing or a photo before saving.', true); return null; }
    if (!data.title && diagrams.length && !data.body.trim()) data.title = diagrams[0].title;
    busy = true; updateState();
    try {
      const extras = {};
      const pendingPhotos = photos.filter(p => !p.saved);
      if (pendingPhotos.length) extras.attachments = pendingPhotos.map(p => ({ kind: 'photo', data_url: p.data_url }));
      if (!pad.empty && (dirty || !note)) {
        const ink = inkDataUrl || pad.toPNG();
        extras.attachments = [...(extras.attachments || []), { kind: 'ink', data_url: ink }];
        extras.strokes = pad.serialize();
      }
      if (noteSegments.length) extras.segments = noteSegments;
      if (!note) note = await api('/notes', { ...data, ...extras, versions: draftVersions, folder_id: $('#ne-folder').value ? Number($('#ne-folder').value) : null });
      else note = await api(`/notes/${note.id}`, { ...data, ...extras }, 'PATCH');
      photos.forEach(p => p.saved = true); draftVersions = []; dirty = false;
      localStorage.removeItem(DRAFT_KEY);
      notify(''); // clear any earlier "add something" message
      if (!quiet) notify('Note saved.');
      onSaved?.(note);
      loadReplay();
      return note;
    } catch (error) { notify(error.message, true); return null; }
    finally { busy = false; updateState(); }
  }
  $('[data-save]').addEventListener('click', () => save());
  $('[data-delete]').addEventListener('click', async () => {
    if (!note || !confirm(`Delete "${note.title}"? Are you sure? This can't be undone.`)) return;
    try { await api(`/notes/${note.id}`, undefined, 'DELETE'); notify('Note deleted.'); const removed = note; reset(); onSaved?.(null, removed); } catch (error) { notify(error.message, true); }
  });
  $('[data-whiteboard]').addEventListener('click', async () => {
    const created = !note;
    if (!$('#ne-title').value.trim() && !body.value.trim()) $('#ne-title').value = `Play diagram · ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
    const saved = (dirty || !note) ? await save({ quiet: true, allowEmpty: true }) : note;
    if (!saved) return;
    ctx.openWhiteboard?.(saved, {
      onSaved: () => loadDiagrams(),
      onClose: async () => {
        await loadDiagrams();
        if (created && note?.id === saved.id && !hasContent()) { // nothing was drawn: don't leave an empty note behind
          try { await api(`/notes/${saved.id}`, undefined, 'DELETE'); reset(); onSaved?.(null, saved); } catch { /* keep it */ }
        }
      },
    });
  });
  $('[data-find-homework]').addEventListener('click', async () => { const saved = dirty ? await save({ quiet: true }) : note; if (saved) ctx.findHomework?.(saved); });
  /** The recap opens under the note, often below the screen: bring it up so the coach sees it arrived. */
  const showRecap = () => $('[data-recap-card]').scrollIntoView?.({ block: 'start', behavior: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  $('[data-recap]').addEventListener('click', async () => {
    const saved = (dirty || !note) ? await save({ quiet: true }) : note;
    if (!saved) return;
    busy = true; updateState(); $('[data-recap-card]').innerHTML = '<p class="loading">Writing the recap…</p>';
    try { note.summary = await api(`/notes/${note.id}/summarize`, { mode: getMode() }); $('[data-recap-card]').innerHTML = recapMarkup(note.summary, body.value); onSaved?.(note); showRecap(); }
    catch (error) { $('[data-recap-card]').innerHTML = ''; notify(error.message, true); }
    finally { busy = false; updateState(); }
  });
  $('[data-recap-card]').addEventListener('click', async e => {
    const recap = note?.summary; if (!recap) return;
    if (e.target.closest('[data-recap-copy]')) {
      const part = (title, rows) => rows.length ? ['', `${title}:`, ...rows.map(x => `- ${x}`)] : [];   // copied text skips empty parts too
      const text = [`Recap: ${note.title}`, recap.summary, ...part('Key points', recap.key_points || []), ...part('Assignments', (recap.to_dos || []).map(t => `${t.player}: ${t.task}${t.due_date ? ` (due ${t.due_date})` : ''}`)), ...part('Decisions', recap.decisions || []), ...part('Follow-ups', recap.questions_to_follow_up || [])].join('\n');
      try { await navigator.clipboard.writeText(text); notify('Recap copied.'); } catch { notify('Copy was blocked by the browser.', true); }
    }
    const sources = e.target.closest('[data-recap-sources]');
    if (sources) { const on = sources.getAttribute('aria-pressed') !== 'true'; sources.setAttribute('aria-pressed', String(on)); sources.textContent = on ? 'Hide sources' : 'Show sources'; sources.closest('.recap-card').classList.toggle('show-sources', on); return; }
    if (e.target.closest('[data-recap-review]')) sendToReview?.(note, recap);
    if (e.target.closest('[data-recap-manual]')) ctx.findHomework?.(note);
    const ev = e.target.closest('[data-recap-event]'); if (ev) { const d = recap.events[Number(ev.dataset.recapEvent)].draft; addToSchedule?.({ ...d, note: `From note: ${note.title}` }); }
    if (e.target.closest('[data-recap-gameplan]')) { $('#ne-notebook').value = 'team_strategy'; const saved = await save({ quiet: true }); if (saved) { note.summary = { ...recap, notebook: 'team_strategy' }; $('[data-recap-card]').innerHTML = recapMarkup(note.summary, body.value); notify('Note moved to Game plan.'); } }
    const cal = e.target.closest('[data-recap-calendar]');
    if (cal) { const t = recap.to_dos[Number(cal.dataset.recapCalendar)]; addToSchedule?.({ type: 'other', title: `Homework due: ${t.player} – ${t.task}`.slice(0, 160), start_at: `${t.due_date}T08:00`, duration_min: 30, audience: t.player_id ? `player:${t.player_id}` : 'team' }); }
  });

  // ---------- Replay (versions or pen strokes) ----------
  async function loadReplay() {
    stopPlay();
    const bar = $('[data-replay]');
    if (view === 'pen' && (pad.strokes.length || note?.strokes?.length)) {
      replay.kind = 'strokes'; replay.items = pad.strokes.length ? pad.serialize() : note.strokes;
    } else {
      replay.kind = 'versions';
      replay.items = note ? await api(`/notes/${note.id}/versions`, undefined, 'GET').catch(() => []) : [...draftVersions];
    }
    bar.hidden = replay.items.length < 2;
    replay.index = replay.items.length; // live view
    syncReplay();
  }
  function syncReplay() {
    const n = replay.items.length, slider = $('[data-replay-slider]');
    slider.max = String(n); slider.value = String(replay.index);
    const preview = $('[data-replay-preview]');
    if (replay.kind === 'strokes') {
      $('[data-replay-label]').textContent = replay.index >= n ? `Live · ${n} strokes` : `Stroke ${replay.index} of ${n}`;
      if (view === 'pen') renderStrokesUpTo($('.pen-canvas'), replay.items, replay.index);
      preview.hidden = true;
      if (replay.index >= n && view === 'pen') pad.redraw();
      return;
    }
    if (replay.index >= n) { preview.hidden = true; $('[data-replay-label]').textContent = `Live · ${n} versions`; return; }
    const v = replay.items[replay.index], prev = replay.items[replay.index - 1];
    const when = new Date(v.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    $('[data-replay-label]').textContent = `Version ${replay.index + 1} of ${n} · ${v.source === 'save' ? 'saved' : v.source === 'convert' ? 'converted' : v.source === 'aivana_fix' ? 'Aivana fix' : v.source === 'restore' ? 'restored' : 'typing'} · ${when}`;
    preview.hidden = false;
    preview.innerHTML = `<div class="version-text">${changedWords(prev?.body || '', v.body).map(w => w.changed ? `<mark class="changed">${esc(w.text)}</mark>` : esc(w.text)).join('')}</div><button type="button" class="secondary compact" data-restore>Restore this version</button>`;
  }
  function stopPlay() { clearInterval(replay.playing); replay.playing = null; const b = root.querySelector('[data-replay-act="play"]'); if (b) { b.textContent = '▶'; b.setAttribute('aria-label', 'Play'); } }
  $('[data-replay]').addEventListener('click', e => {
    const act = e.target.closest('[data-replay-act]')?.dataset.replayAct;
    const n = replay.items.length;
    if (e.target.closest('[data-replay-speed]')) { replay.speed = replay.speed === 1 ? 2 : replay.speed === 2 ? 4 : 1; e.target.textContent = `${replay.speed}×`; if (replay.playing) { stopPlay(); play(); } return; }
    if (!act) return;
    if (act !== 'play') stopPlay();
    if (act === 'start') replay.index = replay.kind === 'strokes' ? 0 : 0;
    if (act === 'back') replay.index = Math.max(0, replay.index - 1);
    if (act === 'fwd') replay.index = Math.min(n, replay.index + 1);
    if (act === 'end') replay.index = n;
    if (act === 'play') { if (replay.playing) stopPlay(); else play(); return; }
    syncReplay();
  });
  function play() {
    const n = replay.items.length;
    if (replay.index >= n) replay.index = 0;
    const b = root.querySelector('[data-replay-act="play"]'); b.textContent = '⏸'; b.setAttribute('aria-label', 'Pause');
    syncReplay();
    replay.playing = setInterval(() => { replay.index++; syncReplay(); if (replay.index >= n) stopPlay(); }, (replay.kind === 'strokes' ? 350 : 1200) / replay.speed);
  }
  $('[data-replay-slider]').addEventListener('input', e => { stopPlay(); replay.index = Number(e.target.value); syncReplay(); });
  $('[data-replay-preview]').addEventListener('click', async e => {
    if (!e.target.closest('[data-restore]')) return;
    const v = replay.items[replay.index];
    if (note) { try { note = await api(`/notes/${note.id}/versions/${v.id}/restore`, {}); body.value = note.body; history.push(note.body); dirty = false; notify('Version restored. The restore is saved as a new version.'); onSaved?.(note); } catch (error) { notify(error.message, true); return; } }
    else { setBody(v.body, 'restore'); notify('Version restored.'); }
    loadReplay(); updateState();
  });

  // ---------- Load / reset / draft ----------
  function reset(prefill = {}) {
    voiceRun += 1; stopRecording(); recorder?.stop(); recorder = null;   // a recording never lands in another note
    note = null; method = 'type'; dirty = false; draftVersions = []; photos = []; inkDataUrl = null; strokesForReplay = []; noteSegments = []; lines = []; dropPlayback();
    $('#ne-title').value = prefill.title || ''; $('#ne-date').value = prefill.note_date || new Date().toLocaleDateString('en-CA'); $('#ne-notebook').value = prefill.notebook || 'personal'; fillFolders(prefill.folder_id ?? '');
    body.value = prefill.body || ''; history.reset(body.value); pad.load([]); renderPhotos();
    $('[data-check]').hidden = true; $('[data-recap-card]').innerHTML = ''; diagrams = []; $('[data-note-diagrams]').hidden = true; setView(readMode(storage)); updateState();
  }
  async function open(id) {
    if ((recordingOn() || lines.length) && !confirm('Your recording is not in a note yet. Open another note and lose it?')) return;
    if (dirty && !confirm('You have unsaved changes. Open another note anyway?')) return;
    try {
      const loaded = await api(`/notes/${id}`, undefined, 'GET');
      reset(); note = loaded; method = note.input_method; noteSegments = note.segments || [];
      $('#ne-title').value = note.title; $('#ne-date').value = note.note_date; $('#ne-notebook').value = note.notebook; fillFolders(note.folder_id ?? '');
      body.value = note.body; history.reset(note.body);
      pad.load(note.strokes || []); strokesForReplay = note.strokes || [];
      photos = note.attachments.filter(a => a.kind === 'photo').map(a => ({ data_url: `/api/notes/${note.id}/attachments/${a.id}`, saved: true }));
      renderPhotos();
      $('[data-recap-card]').innerHTML = recapMarkup(note.summary, body.value);
      setView(note.strokes?.length && (method === 'pen' || !note.body.trim()) ? 'pen' : 'type');
      dirty = false; updateState(); loadDiagrams(); notify(''); root.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    } catch (error) { notify(error.message, true); }
  }
  setInterval(() => { if (dirty) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...snapshot(), note_id: note?.id ?? null, saved_at: Date.now(), user_id: whoAmI() })); } catch { /* storage full or blocked */ } } }, 5000);
  function restoreDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (!draft || !draft.body?.trim() || draft.note_id) return false;
      if (draft.user_id !== undefined && draft.user_id !== whoAmI()) return false;   // another person's draft on a shared computer
      reset(draft); dirty = true; updateState(); return true;
    } catch { return false; }
  }

  root.addEventListener('click', e => {
    const tab = e.target.closest('[data-input]'); if (tab) chooseInput(tab.dataset.input);
    const d = e.target.closest('[data-open-diagram-note]'); if (d) ctx.openWhiteboard?.(note, { id: Number(d.dataset.openDiagramNote), onSaved: () => loadDiagrams(), onClose: () => loadDiagrams() });
  });
  // Alt+1 Type, Alt+2 Voice (start/stop), Alt+3 Pen, Alt+4 Photo, while the editor is on screen.
  document.addEventListener('keydown', e => {
    const mode = shortcutMode(e); if (!mode || !root.isConnected || !root.offsetParent) return;
    e.preventDefault(); chooseInput(mode);
  });
  reset();
  /** Signing out: no note text stays behind in this browser. */
  function forgetDraft() { dirty = false; try { localStorage.removeItem(DRAFT_KEY); } catch { /* nothing was stored */ } }
  return { open, reset, restoreDraft, forgetDraft, get unsaved() { return dirty && hasContent(); }, get noteId() { return note?.id ?? null; }, applyText: (text) => { setBody(text, 'aivana_fix'); } , focus: () => body.focus(), refreshFolders: () => fillFolders(note ? note.folder_id ?? '' : $('#ne-folder').value) };
}
