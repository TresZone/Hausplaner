import type { Opening, WindowMode } from '../model/types';

/** Maximum width of a single opening sash, in cm. Fixed glass always spans the opening. */
export const SINGLE_SASH_WIDTH = 110;

export function windowMode(o: Pick<Opening, 'width' | 'windowMode'>): WindowMode {
  // A single casement stays operable if a two-part window is temporarily narrowed.
  return o.windowMode === 'fixed' ? 'fixed' : o.width > SINGLE_SASH_WIDTH ? o.windowMode ?? 'openable' : 'openable';
}

export function windowPanes(o: Pick<Opening, 'width' | 'windowMode'>) {
  const mode = windowMode(o);
  if (mode === 'fixed' || o.width <= SINGLE_SASH_WIDTH) return [{ side: 'single', opens: mode !== 'fixed' }] as const;
  return [{ side: 'left', opens: mode !== 'right' }, { side: 'right', opens: mode !== 'left' }] as const;
}
export type PaneSide = ReturnType<typeof windowPanes>[number]['side'];
