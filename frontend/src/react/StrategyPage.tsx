// "Strategy" in the player app: the boards the coach shared, view only.
import { fieldSvg } from '../strategy-field.js';
import { PageState } from './PageState';
import { useLoad, type Api } from './useLoad';

interface Board { id: string; title: string; date?: string | null; opponent?: string | null; notes?: string | null }

async function loadBoards(api: Api) {
  const boards = await api<Board[]>('/me/strategy');
  return Promise.all(boards.map(b => api<Board>(`/me/strategy/${encodeURIComponent(b.id)}`)));
}

export function StrategyPage({ api }: { api: Api }) {
  const { data, error } = useLoad(api, loadBoards);
  if (!data) return <PageState error={error} />;
  if (!data.length) return <section className="pa-card"><p className="pa-empty">Your coach hasn't shared any strategy boards with you yet.</p></section>;
  return data.map(b => (
    <section key={b.id} className="pa-card pa-board">
      <h3>{b.title}</h3>
      <small>{`${[b.date, b.opponent].filter(Boolean).join(' · ')} · view only`}</small>
      {/* The same drawing code as the coach's board; it escapes every name and text it puts in the picture. */}
      <div className="pa-field" dangerouslySetInnerHTML={{ __html: fieldSvg(b, [], { interactive: false }) }} />
      {b.notes ? <p>{b.notes}</p> : null}
    </section>
  ));
}
