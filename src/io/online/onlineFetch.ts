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
    name: 'Die Adresssuche von OpenStreetMap',
    owner: 'OpenStreetMap Foundation',
    purpose: 'Adresse in Koordinaten umwandeln',
    sends: 'den eingegebenen Adresstext',
  },
  {
    origin: 'https://www.gds.hessen.de',
    name: 'Das Kataster Hessen',
    owner: 'Land Hessen (HVBG)',
    purpose: 'Flurstücke, Gebäude und Straßen aus dem Liegenschaftskataster',
    sends: 'Gemarkung, Flur und Flurstücksnummer oder einen Kartenausschnitt (bei fehlender Hausnummer mit dem Straßennamen)',
  },
  {
    origin: 'https://www.gds-srv.hessen.de',
    name: 'Der Kartenserver Hessen',
    owner: 'Land Hessen (HVBG)',
    purpose:
      'Luftbilder und Karten zum Auswählen des Grundstücks und als Hintergrund im Plan und in 3D; amtliche Hausadressen, wenn das Kataster nicht antwortet',
    sends: 'nur den gezeigten Kartenausschnitt bzw. einen Ausschnitt um die Straße (Koordinaten)',
  },
  {
    origin: 'https://www.geoportal.hessen.de',
    name: 'Das Geoportal Hessen',
    owner: 'Land Hessen (HVBG)',
    purpose: 'Flurstücke als Ersatz, wenn das Kataster die Anfrage ablehnt (dieselben amtlichen Daten im INSPIRE-Format)',
    sends: 'nur einen Kartenausschnitt (Koordinaten)',
  },
  {
    origin: 'https://inspire-hessen.de',
    name: 'Der INSPIRE-Dienst Hessen',
    owner: 'Land Hessen (HVBG)',
    purpose:
      'Dachformen und Höhen der Nachbarhäuser; Hausadressen, Flurstücke, Nachbarhäuser und Straßen, wenn das Kataster oder der Kartenserver die Anfrage ablehnt',
    sends:
      'einen Kartenausschnitt (Koordinaten), bei der Adresssuche dazu die Hausnummer und die amtlichen Nummern der Straßen dort; bei der Suche nach dem Flurstück Gemarkung, Flur und Flurstücksnummer',
  },
] as const;

export const ALLOWED_ORIGINS: readonly string[] = ONLINE_SERVERS.map((server) => server.origin);

export class OnlineError extends Error {
  constructor(
    message: string,
    /** "blocked": refused by the safety rules; "network": no answer; "server": bad answer. */
    readonly kind: 'blocked' | 'network' | 'server' | 'aborted',
    /** HTTP status of a refused request (e.g. 429 "too many requests", 503 "unavailable"), if there was one. */
    readonly status?: number,
    /** The error this one explains in other words (its message is the technical reason). */
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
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
export function onlineFetchText(request: OnlineRequest, fetcher: Fetcher = browserFetch): Promise<string> {
  return onlineFetch(request, fetcher, (response, maxBytes) => readLimited(response, maxBytes, 'text'));
}

/**
 * Fetches an image (aerial photo, map) from an allowed server under the same rules. Only answers that say they
 * are an image are taken; a server error page or an XML error message ("ServiceException") is refused.
 */
export function onlineFetchImage(request: OnlineRequest, fetcher: Fetcher = browserFetch): Promise<Blob> {
  return onlineFetch(request, fetcher, async (response, maxBytes) => {
    const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!IMAGE_TYPES.includes(type)) throw new OnlineError('Der Server hat kein Bild geschickt.', 'server');
    return new Blob([await readLimited(response, maxBytes, 'bytes')], { type });
  });
}

/** Name of a server as the subject of an error text, e.g. "Das Kataster Hessen". */
const serverName = (origin?: string): string => ONLINE_SERVERS.find((entry) => entry.origin === origin)?.name ?? 'Der Server';

/** Error text for a refused request, naming the server and explaining the common cases in plain words. */
export function statusMessage(status: number, origin?: string): string {
  const server = serverName(origin);
  if (status === 429) return `${server} meldet zu viele Anfragen (429), bitte eine Minute warten.`;
  // Seen at the land registry: its front server refuses requests of some browsers ("Falsche oder unbekannte
  // url"), whatever the network, while the same request from other programs works
  if (status === 403) return `${server} lehnt Anfragen von diesem Browser gerade ab (403).`;
  if (status >= 500) return `${server} ist gerade gestört (${status}).`;
  return `${server} meldet einen Fehler (${status}).`;
}

/** The technical reason of an error, e.g. "Der Server ist gerade gestört (503)": the innermost message. */
export function errorReason(error: unknown): string {
  let current = error;
  while (current instanceof Error && current.cause instanceof Error) current = current.cause;
  return current instanceof Error ? current.message.replace(/\.$/, '') : 'unbekannter Fehler';
}

/** True for errors that often go away on their own: too many requests, server busy or broken for a moment. */
export function isTemporary(error: unknown): boolean {
  return error instanceof OnlineError && error.kind === 'server' && error.status !== undefined && (error.status === 429 || error.status >= 500);
}

/** A request that failed for a passing reason is tried once more after this pause (ms). */
export const RETRY_DELAY_MS = 2000;

/** Runs a request; if it fails for a reason that often passes by itself, waits a moment and tries once more. */
export async function withRetry<T>(
  job: () => Promise<T>,
  signal?: AbortSignal,
  delay = RETRY_DELAY_MS,
): Promise<T> {
  try {
    return await job();
  } catch (error) {
    if (!isTemporary(error) || signal?.aborted) throw error;
    await wait(delay);
    if (signal?.aborted) throw new OnlineError('Abgebrochen.', 'aborted');
    return job();
  }
}

/** Image types the app accepts from map servers. */
const IMAGE_TYPES = ['image/jpeg', 'image/png'];

async function onlineFetch<T>(
  request: OnlineRequest,
  fetcher: Fetcher,
  read: (response: Response, maxBytes: number) => Promise<T>,
): Promise<T> {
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
    const server = serverName(url.origin);
    throw new OnlineError(
      controller.signal.aborted
        ? `${server} antwortet nicht (Zeitlimit überschritten).`
        : `${server} ist nicht erreichbar (keine Internetverbindung oder Zugriff abgelehnt).`,
      'network',
    );
  }
  try {
    if (!response.ok) throw new OnlineError(statusMessage(response.status, url.origin), 'server', response.status);
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) throw new OnlineError('Die Antwort des Servers ist zu groß.', 'server');
    return await read(response, maxBytes);
  } catch (error) {
    if (error instanceof OnlineError) throw error;
    if (request.signal?.aborted) throw new OnlineError('Abgebrochen.', 'aborted');
    throw new OnlineError('Die Antwort des Servers konnte nicht gelesen werden.', 'server');
  } finally {
    clearTimeout(timeout);
    request.signal?.removeEventListener('abort', onAbort);
  }
}

/** Reads the body as UTF-8 text or as bytes and stops as soon as it gets larger than allowed. */
async function readLimited(response: Response, maxBytes: number, as: 'text'): Promise<string>;
async function readLimited(response: Response, maxBytes: number, as: 'bytes'): Promise<Uint8Array<ArrayBuffer>>;
async function readLimited(response: Response, maxBytes: number, as: 'text' | 'bytes'): Promise<string | Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new OnlineError('Die Antwort des Servers ist zu groß.', 'server');
  const reader = response.body?.getReader();
  if (!reader) {
    if (as === 'text') {
      const text = await response.text();
      if (text.length > maxBytes) throw tooLarge();
      return text;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw tooLarge();
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return as === 'text' ? new TextDecoder('utf-8').decode(bytes) : bytes;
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
