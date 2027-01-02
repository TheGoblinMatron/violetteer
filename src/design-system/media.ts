import { useMemo, useSyncExternalStore } from 'react';
export function useMediaQuery(query: string) {
  const media = useMemo(() => window.matchMedia(query), [query]);
  return useSyncExternalStore(
    useMemo(
      () => (notify: () => void) => {
        media.addEventListener('change', notify);
        return () => media.removeEventListener('change', notify);
      },
      [media],
    ),
    () => media.matches,
  );
}
