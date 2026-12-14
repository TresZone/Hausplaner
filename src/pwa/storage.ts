/** Both Pages paths have the same browser origin. Never migrate or fall back to a live plan. */
export function storageKey(key: string, beta = import.meta.env.MODE === 'beta'): string {
  return beta ? 'beta.' + key : key;
}
