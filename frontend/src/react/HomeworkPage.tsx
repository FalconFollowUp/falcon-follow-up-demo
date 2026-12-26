// "My homework" in the player app. Read-only: the coach marks homework done.
import { homeworkDetails, homeworkStatus, STATUS_LABEL } from '../homework.js';
import { PageState } from './PageState';
import { useLoad, type Api } from './useLoad';

export interface Homework {
  text: string;
  date: string;
  due_date?: string | null;
  completed?: boolean;
  skill?: string | null;
}

export function HomeworkList({ rows }: { rows: Homework[] }) {
  if (!rows.length) return <p className="pa-empty">No homework right now. 🎉</p>;
  return (
    <ul className="pa-list">
      {rows.map((h, i) => {
        const status = homeworkStatus(h);
        return (
          <li key={i} className={`hw hw-${status}`}>
            <span className="hw-chip">{STATUS_LABEL[status]}</span>
            <div><strong>{h.text}</strong><small>{homeworkDetails(h)}</small></div>
          </li>
        );
      })}
    </ul>
  );
}

export function HomeworkPage({ api }: { api: Api }) {
  const { data, error } = useLoad<Homework[]>(api, '/me/homework');
  if (!data) return <PageState error={error} />;
  return (
    <section className="pa-card">
      <p className="pa-help">Homework your coach gave you. Your coach marks it done after you talk about it.</p>
      <HomeworkList rows={data} />
    </section>
  );
}
