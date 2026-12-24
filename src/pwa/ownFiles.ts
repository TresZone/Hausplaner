/**
 * Reads a small file of the app itself (version number, the other channel) from the server the app came from.
 * Every other address is refused: requests to the internet belong in io/online/onlineFetch.ts.
 */
export async function fetchOwnFile(path: string, page = location.href): Promise<Response> {
  const url = new URL(path, page);
  if (url.origin !== new URL(page).origin) throw new Error(`Not a file of the app: ${url.origin}`);
  return fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(4000) });
}
