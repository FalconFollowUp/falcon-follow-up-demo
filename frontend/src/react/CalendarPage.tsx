// "Calendar" in the player app: the team calendar for the next 6 weeks, view only.
import { groupByDay } from '../calendar-days.js';
import { dayLabel } from '../homework.js';
import { PageState } from './PageState';
import { useLoad, type Api } from './useLoad';

export interface TeamEvent {
  type: string;
  title: string;
  start_at?: string | null;
  date?: string | null;
  location?: string | null;
  opponent?: string | null;
}

export function EventList({ events }: { events: TeamEvent[] }) {
  if (!events.length) return <p className="pa-empty">Nothing on the team calendar in the next 6 weeks.</p>;
  return groupByDay(events).map(([day, list]) => (
    <div key={day} className="pa-day">
      <h3>{dayLabel(day)}</h3>
      <ul className="pa-list">
        {list.map((e, i) => (
          <li key={i} className={`ev ev-${e.type}`}>
            <span className="ev-type">{e.type}</span>
            <div>
              <strong>{e.title}</strong>
              <small>{`${(e.start_at || '').slice(11, 16)}${e.location ? ` · ${e.location}` : ''}${e.opponent ? ` · vs ${e.opponent}` : ''}`}</small>
            </div>
          </li>
        ))}
      </ul>
    </div>
  ));
}

export function CalendarPage({ api }: { api: Api }) {
  const { data, error } = useLoad<TeamEvent[]>(api, '/me/calendar');
  if (!data) return <PageState error={error} />;
  return (
    <section className="pa-card">
      <p className="pa-help">Team practices, games, film and lifts for the next 6 weeks.</p>
      <EventList events={data} />
    </section>
  );
}
