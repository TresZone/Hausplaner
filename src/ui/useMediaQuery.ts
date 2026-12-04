import { useSyncExternalStore } from 'react';

/** True while the CSS media query matches (updates on resize / rotation). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    // No window while rendering to a string (tests): treat as "not matching"
    () => false,
  );
}
