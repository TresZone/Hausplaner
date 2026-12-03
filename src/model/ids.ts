import type { Id } from './types';

/** Creates a unique id like "wall_3f9a1c2e". */
export function createId(prefix: string): Id {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${random}`;
}
