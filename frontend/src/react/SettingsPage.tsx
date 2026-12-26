// "Settings" in the player app. The app's own click handler starts the tour (data-replay-tour).
export function SettingsPage() {
  return (
    <section className="pa-card pa-settings">
      <h3>Guided tour</h3>
      <p className="pa-help">A short walk through your pages: homework, calendar, notes, chat, film and strategy. It started by itself once, at your first sign-in.</p>
      <button type="button" className="pa-btn" data-replay-tour="">Replay tour</button>
    </section>
  );
}
