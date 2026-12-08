import { createSignal, onSettled, type Accessor } from "solid-js";

const listCache: Map<string, MediaQueryList> = new Map<string, MediaQueryList>();

function mediaQueryList(query: string): MediaQueryList {
  const cached: MediaQueryList | undefined = listCache.get(query);
  if (cached !== undefined) {
    return cached;
  }
  const list: MediaQueryList = window.matchMedia(query);
  listCache.set(query, list);
  return list;
}

/**
 * Server and first client render answer `false`, matching the old app's
 * server snapshot. The settled effect applies the real match before the first
 * user interaction.
 */
export function useMediaQuery(query: string): Accessor<boolean> {
  const [matches, setMatches] = createSignal<boolean>(false);

  onSettled(() => {
    const list: MediaQueryList = mediaQueryList(query);
    const update = (): void => {
      setMatches(list.matches);
    };
    update();
    list.addEventListener("change", update);
    return (): void => {
      list.removeEventListener("change", update);
    };
  });

  return matches;
}
