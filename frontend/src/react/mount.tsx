// Puts a React page inside the plain JavaScript app. Returns the function that takes it out again.
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarPage } from './CalendarPage';
import { HomePage, type Player } from './HomePage';
import { HomeworkPage } from './HomeworkPage';
import { FilmPage } from './FilmPage';
import { NotesPage, type Notify } from './NotesPage';
import { SettingsPage } from './SettingsPage';
import { StrategyPage } from './StrategyPage';
import type { Api } from './useLoad';

interface Context { api: Api; notify: Notify; player?: Player | null; userName?: string | null }

const PAGES = {
  home: c => <HomePage api={c.api} player={c.player} userName={c.userName} />,
  homework: c => <HomeworkPage api={c.api} />,
  calendar: c => <CalendarPage api={c.api} />,
  notes: c => <NotesPage api={c.api} notify={c.notify} />,
  film: c => <FilmPage api={c.api} />,
  strategy: c => <StrategyPage api={c.api} />,
  settings: () => <SettingsPage />,
} satisfies Record<string, (c: Context) => ReactNode>;

export function mountPage(box: Element, page: keyof typeof PAGES, context: Context): () => void {
  const root = createRoot(box);
  root.render(PAGES[page](context));
  return () => root.unmount();
}
