/** Events grouped by day, in date order (the player's Home and Calendar pages).
 * @template {{ start_at?: string | null, date?: string | null }} E
 * @param {E[]} events
 * @returns {[string, E[]][]} */
export function groupByDay(events) {
  const days = new Map();
  for (const e of [...events].sort((a, b) => (a.start_at || '').localeCompare(b.start_at || ''))) {
    const day = (e.date || e.start_at || '').slice(0, 10);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(e);
  }
  return [...days.entries()];
}
