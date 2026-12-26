// Homework rules shared by the player's Home page (plain JavaScript) and My homework page (React).

const today = () => new Date().toISOString().slice(0, 10);

/** @param {string} iso a date such as 2026-11-26 */
export const dayLabel = (iso) => new Date(`${iso}T12:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** Late / due soon / open / done, computed from dates (no AI).
 * @param {{ completed?: boolean, due_date?: string | null }} h
 * @returns {'late' | 'soon' | 'open' | 'done'} */
export function homeworkStatus(h, now = today()) {
  if (h.completed) return 'done';
  if (h.due_date && h.due_date < now) return 'late';
  if (h.due_date) { const days = (new Date(h.due_date).getTime() - new Date(now).getTime()) / 86400000; if (days <= 3) return 'soon'; }
  return 'open';
}

export const STATUS_LABEL = { late: 'Late', soon: 'Due soon', open: 'Open', done: 'Done' };

/** The small line under a homework item: when it was given, when it is due, and the skill if the coach named one.
 * @param {{ date: string, due_date?: string | null, skill?: string | null }} h */
export const homeworkDetails = (h) => `From ${dayLabel(h.date)}${h.due_date ? ` · due ${dayLabel(h.due_date)}` : ' · no due date'}${h.skill && !/^Not /.test(h.skill) ? ` · ${h.skill}` : ''}`;
