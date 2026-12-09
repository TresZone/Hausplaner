/**
 * The ONLY place where the app talks to servers on the internet (online mode, format 6).
 *
 * Safety rules, enforced here for every request:
 * - Only in online projects: an offline project never gets past the first check.
 * - Only HTTPS, only GET, only the fixed list of official servers below (the same list is set as
 *   Content-Security-Policy in index.html, so the browser itself blocks every other address – including
 *   devices in the home network such as the router).
 * - No cookies or other credentials, no redirects to other addresses.
 * - Time limit and size limit; the answer is returned as plain text and only ever read as data.
 */

/** Servers the online mode may contact, and what for. Keep in sync with the CSP in vite.config.ts. */
export const ONLINE_SERVERS = [
  {
    origin: 'https://nominatim.openstreetmap.org',
    owner: 'OpenStreetMap Foundation',
    purpose: 'Adresse in Koordinaten umwandeln',
    sends: 'den eingegebenen Adresstext',
  },
  {
    origin: 'https://www.gds.hessen.de',
    owner: 'Land Hessen (HVBG)',
    purpose: 'Flurstücke, Gebäude und Straßen aus dem Liegenschaftskataster',
    sends: 'Gemarkung, Flur und Flurstücksnummer oder einen Kartenausschnitt (bei fehlender Hausnummer mit dem Straßennamen)',
  },
] as const;

export const ALLOWED_ORIGINS: readonly string[] = ONLINE_SERVERS.map((server) => server.origin);

export class OnlineError extends Error {
  constructor(
    message: string,
    /** "blocked": refused by the safety rules; "network": no answer; "server": bad answer. */
    readonly kind: 'blocked' | 'network' | 'server' | 'aborted',
  ) {
    super(message);
  }
}

export interface OnlineRequest {
  /** Mode of the open project: requests are only made in online projects. */
  readonly mode: 'offline' | 'online';
  readonly url: string;
  /** Largest accepted answer (bytes). */
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
  readonly accept?: string;
  readonly signal?: AbortSignal;
}

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 20_000;

/** Checks a request against the safety rules; returns the parsed URL or throws OnlineError("blocked"). */
export function checkOnlineRequest(mode: OnlineRequest['mode'], url: string): URL {
  if (mode !== 'online') {
    throw new OnlineError('Dieses Projekt ist im Offline-Modus – es wird keine Verbindung aufgebaut.', 'blocked');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new OnlineError('Ungültige Adresse.', 'blocked');
  }
  if (parsed.protocol !== 'https:') throw new OnlineError('Nur verschlüsselte Verbindungen (HTTPS) sind erlaubt.', 'blocked');
  if (parsed.username || parsed.password) throw new OnlineError('Zugangsdaten in Adressen sind nicht erlaubt.', 'blocked');
  if (!ALLOWED_ORIGINS.includes(parsed.origin)) {
    throw new OnlineError(`Der Server ${parsed.host} steht nicht auf der Liste der erlaubten Server.`, 'blocked');
  }
  return parsed;
}

export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

/** Default fetch of the browser; tests pass their own. */
const browserFetch: Fetcher = (input, init) => fetch(input, init);

/** Fetches text from an allowed server under the safety rules above. */
export async function onlineFetchText(request: OnlineRequest, fetcher: Fetcher = browserFetch): Promise<string> {
  const url = checkOnlineRequest(request.mode, request.url);
  const maxBytes = request.maxBytes ?? DEFAULT_MAX_BYTES;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), request.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  request.signal?.addEventListener('abort', onAbort);
  let response: Response;
  try {
    response = await fetcher(url.href, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      // Only the app's address (no page path) goes along, as the OpenStreetMap usage policy asks for
      referrerPolicy: 'strict-origin-when-cross-origin',
      headers: { Accept: request.accept ?? '*/*' },
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timeout);
    request.signal?.removeEventListener('abort', onAbort);
    if (request.signal?.aborted) throw new OnlineError('Abgebrochen.', 'aborted');
    throw new OnlineError(
      controller.signal.aborted
        ? 'Der Server antwortet nicht (Zeitlimit überschritten).'
        : 'Keine Verbindung zum Server. Bist du online? (Manche Server erlauben den Zugriff aus dem Browser nicht.)',
      'network',
    );
  }
  try {
    if (!response.ok) throw new OnlineError(`Der Server meldet einen Fehler (${response.status}).`, 'server');
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) throw new OnlineError('Die Antwort des Servers ist zu groß.', 'server');
    return await readLimited(response, maxBytes);
  } catch (error) {
    if (error instanceof OnlineError) throw error;
    if (request.signal?.aborted) throw new OnlineError('Abgebrochen.', 'aborted');
    throw new OnlineError('Die Antwort des Servers konnte nicht gelesen werden.', 'server');
  } finally {
    clearTimeout(timeout);
    request.signal?.removeEventListener('abort', onAbort);
  }
}

/** Reads the body as UTF-8 text and stops as soon as it gets larger than allowed. */
async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (text.length > maxBytes) throw new OnlineError('Die Antwort des Servers ist zu groß.', 'server');
    return text;
  }
  const decoder = new TextDecoder('utf-8');
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new OnlineError('Die Antwort des Servers ist zu groß.', 'server');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** Spaces requests to one server (the OpenStreetMap address search allows at most one per second). */
export class RateLimiter {
  private last = -Infinity;

  constructor(
    private readonly intervalMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Milliseconds to wait before the next request may go out (0: right away); reserves the slot. */
  reserve(): number {
    const time = this.now();
    const next = Math.max(time, this.last + this.intervalMs);
    this.last = next;
    return next - time;
  }
}

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
