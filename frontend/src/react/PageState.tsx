/** What a page shows before its data is there: "Loading…", or why it could not be loaded. */
export function PageState({ error }: { error: string }) {
  return error
    ? <section className="pa-card"><p className="pa-empty">{error}</p></section>
    : <p className="pa-empty">Loading…</p>;
}
