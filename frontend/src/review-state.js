
export const appliesTo = (item, playerId) => item.player_id === playerId || item.player_ids?.includes(playerId);
// The AI's confidence label was measured to be unreliable ("high" right 60% of the time), so it is never shown as a
// colour or a level. A draft only says "Check this" when there is a concrete reason: a warning, or a low label.
export const needsCheck = (item) => item.confidence === 'low' || Boolean(item.warnings?.length) || Boolean(item.attribution_check);
export const reviewPriority = (item) => !item.player_id && !item.player_ids?.length ? 0 : needsCheck(item) ? 1 : 2;
export const escapeText = (value = '') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
export function highlightSource(note, quote) {
  const start = quote ? note.indexOf(quote) : -1;
  return start < 0 ? escapeText(note) : `${escapeText(note.slice(0,start))}<mark>${escapeText(quote)}</mark>${escapeText(note.slice(start+quote.length))}`;
}
export function reviewIssues(item, meeting) {
  const issues = [];
  const shared = item.scope === 'team' && item.kind !== 'action' && item.player_ids?.length;
  if (!shared && !meeting.attendees.includes(item.player_id)) issues.push('Choose an attendee.');
  if (!item.text?.trim()) issues.push('Add the coach’s record.');
  if (!item.quote?.trim() || !meeting.note.includes(item.quote)) issues.push('Use a verbatim source quote from the note.');
  if (item.due_date && item.due_date < meeting.date) issues.push('Deadline precedes the meeting date.');
  return issues;
}

/** F2: a shared group card ("Both receivers…") becomes one item per attendee. Each still needs approval. */
export function giveToEveryone(item, attendees, newId = () => globalThis.crypto.randomUUID()) {
  return attendees.map(playerId => ({
    ...item, id: newId(), player_id: playerId, scope: 'player', player_ids: undefined, group_record_id: undefined, display_group: undefined,
    match_method: 'team', mention: item.mention, confidence: item.confidence === 'low' ? 'medium' : item.confidence,
    warnings: ['Given to everyone in this meeting by the coach. Check it before approving.'],
  }));
}
/** Cards that can be given to everyone: not yet matched to one player, in a meeting with 2+ attendees. */
export const canGiveToEveryone = (item, meeting) => !item.player_id && !(item.scope === 'team' && item.player_ids?.length) && meeting.attendees.length > 1;

/** F5: "requires correction" notes disappear once every card is valid; other notes stay. */
const CORRECTION = /require[s]? correction|unmatched|invalid source|cannot be saved|^record \d+:/i;
export function visibleWarnings(warnings, draft, meeting) {
  const allValid = draft.length > 0 && draft.every(i => reviewIssues(i, meeting).length === 0);
  return allValid ? warnings.filter(w => !CORRECTION.test(w)) : warnings;
}

/** F1: the message shown instead of a second review of the same note. */
export function alreadySentText(meeting) {
  const day = (meeting.saved_at || meeting.date || '').slice(0, 10);
  return `Already sent to review on ${day}.`;
}

/** A Recap's homework as cards to check. Whole-team homework and unknown names come along without a player: the coach
 * chooses one, or presses Give to everyone. Saving stays off until then. */
export function recapDrafts(recap, noteDate, newId = () => globalThis.crypto.randomUUID()) {
  return recap.to_dos.map(t => ({
    id: newId(), schema_version: 2, player_id: t.player_id || null, scope: 'player', kind: 'action', text: t.task, topic: null, skill: null, tags: [],
    quote: t.source_found ? t.source_text : '', due_date: t.due_date && t.due_date >= noteDate ? t.due_date : null, deadline_text: t.due_phrase,
    confidence: 'medium', mention: t.player, match_method: t.player_id ? 'full_name' : 'unmatched', sensitive: false,
    warnings: [t.player_id ? 'From the Recap. Check the player, homework, date and quote before saving.'
      : t.audience === 'team' ? 'Homework for the whole team. Tick who was there, then press Give to everyone, or choose one player.'
        : `"${t.player}" is not on your roster. Choose the player.`],
  }));
}
/** What the coach reads after sending a Recap's homework to review. */
export function recapSentText(recap) {
  const team = recap.to_dos.some(t => !t.player_id && t.audience === 'team'), unknown = recap.to_dos.some(t => !t.player_id && t.audience !== 'team');
  return `Homework from the Recap is ready to check. ${team ? 'For whole-team homework, tick who was there and press Give to everyone. ' : ''}${unknown ? 'Choose the player where the name is not on your roster. ' : ''}Nothing is saved until you approve it.`;
}
