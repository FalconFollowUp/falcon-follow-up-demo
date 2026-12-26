// "Home" in the player app: the homework still to do and the next team events.
import { EventList, type TeamEvent } from './CalendarPage';
import { HomeworkList, type Homework } from './HomeworkPage';
import { PageState } from './PageState';
import { useLoad, type Api } from './useLoad';

export interface Player { name?: string | null; number?: string | number | null; position?: string | null }

export function HomePage({ api, player, userName }: { api: Api; player?: Player | null; userName?: string | null }) {
  const homework = useLoad<Homework[]>(api, '/me/homework');
  const calendar = useLoad<TeamEvent[]>(api, '/me/calendar');
  if (!homework.data || !calendar.data) return <PageState error={homework.error || calendar.error} />;
  const open = homework.data.filter(h => !h.completed);
  // The app's own click handler opens the page named in data-page, for the menu and for these two links.
  return (
    <>
      <div className="pa-hello">
        <h2>{`Hi ${(player?.name || userName || '').split(' ')[0] || 'there'} 👋`}</h2>
        <p>{player ? `#${player.number} · ${player.position || ''}` : ''}</p>
      </div>
      <div className="pa-grid">
        <section className="pa-card">
          <h3>Homework to do <small>{open.length}</small></h3>
          <HomeworkList rows={open.slice(0, 4)} />
          <button type="button" className="pa-link" data-page="homework">See all homework →</button>
        </section>
        <section className="pa-card">
          <h3>Coming up</h3>
          <EventList events={calendar.data.slice(0, 5)} />
          <button type="button" className="pa-link" data-page="calendar">Open calendar →</button>
        </section>
      </div>
    </>
  );
}
