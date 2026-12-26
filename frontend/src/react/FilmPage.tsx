// "Film" in the player app: the film the coach shared with this player.
import { PageState } from './PageState';
import { useLoad, type Api } from './useLoad';

export interface Film {
  id: number;
  title: string;
  film_date?: string | null;
  source_type?: string;
  playable?: boolean;
  link_kind?: string | null;
  embed_id?: string | null;
  link?: string | null;
}

export function FilmPlayer({ film: f }: { film: Film }) {
  if (f.source_type === 'upload' && f.playable) return <video controls preload="metadata" src={`/api/films/${f.id}/stream`} />;
  if (f.link_kind === 'youtube' && f.embed_id) return <iframe title={f.title} src={`https://www.youtube-nocookie.com/embed/${f.embed_id}`} allowFullScreen loading="lazy" />;
  if (f.link_kind === 'vimeo' && f.embed_id) return <iframe title={f.title} src={`https://player.vimeo.com/video/${f.embed_id}`} allowFullScreen loading="lazy" />;
  if (f.link) return <a className="pa-btn" href={f.link} target="_blank" rel="noopener noreferrer">Open film</a>;
  return <p className="pa-empty">This film can't play in the browser yet.</p>;
}

export function FilmPage({ api }: { api: Api }) {
  const { data, error } = useLoad<Film[]>(api, '/me/films');
  if (!data) return <PageState error={error} />;
  if (!data.length) return <section className="pa-card"><p className="pa-empty">Your coach hasn't shared any film with you yet.</p></section>;
  return (
    <div className="pa-films">
      {data.map(f => (
        <section key={f.id} className="pa-card pa-film"><h3>{f.title}</h3><small>{f.film_date || ''}</small><FilmPlayer film={f} /></section>
      ))}
    </div>
  );
}
