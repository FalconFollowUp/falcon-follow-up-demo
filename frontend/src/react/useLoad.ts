import { useEffect, useState } from 'react';

/** Talks to the app's server. A body makes it a POST. An ended session goes to the sign-in page by itself. */
export type Api = <T>(path: string, body?: unknown, method?: string) => Promise<T>;

/** Loads a page's data when it opens: an address, or a function for pages that need several. (Define that function
 *  outside the component: a new one on every render would load again and again.)
 *  Gives the data, or the message to show when it could not be loaded. */
export function useLoad<T>(api: Api, source: string | ((api: Api) => Promise<T>)): { data: T | null; error: string } {
  const [state, setState] = useState<{ data: T | null; error: string }>({ data: null, error: '' });
  useEffect(() => {
    let left = false;   // the player may open another page before the answer arrives
    setState({ data: null, error: '' });
    (typeof source === 'string' ? api<T>(source) : source(api)).then(
      data => { if (!left) setState({ data, error: '' }); },
      (e: Error) => { if (!left) setState({ data: null, error: e.message }); },
    );
    return () => { left = true; };
  }, [api, source]);
  return state;
}
