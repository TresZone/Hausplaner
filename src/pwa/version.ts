import { fetchOwnFile } from './ownFiles';

// Filled in by vite.config.ts at build time ("define"). Missing in tests, hence the typeof checks.
declare const __APP_VERSION__: string;
declare const __BUILD_TIME__: string;
declare const __BUILD_COMMIT__: string;

export interface BuildInfo {
  /** Build time as ISO string, null when running from the dev server or in tests. */
  readonly time: string | null;
  /** Short git commit the build was made from (GitHub Actions), null for local builds. */
  readonly commit: string | null;
}

/** "0.2.87", null in tests. The beta says so everywhere the number is shown. */
export const APP_VERSION: string | null = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : null;

export const versionName = (version: string, beta = import.meta.env.MODE === 'beta'): string => (beta ? `${version} Beta` : version);

/** The version whose files the service worker holds now (after an update: the new one), null if unknown. */
export async function installedVersion(load: (path: string) => Promise<Pick<Response, 'ok' | 'json'>> = fetchOwnFile): Promise<string | null> {
  try {
    const response = await load('./version.json');
    const data: unknown = response.ok ? await response.json() : null;
    const version = (data as { version?: unknown } | null)?.version;
    return typeof version === 'string' && /^\d+(\.\d+)*$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

export const BUILD_INFO: BuildInfo = {
  time: typeof __BUILD_TIME__ === 'string' && __BUILD_TIME__ ? __BUILD_TIME__ : null,
  commit: typeof __BUILD_COMMIT__ === 'string' && __BUILD_COMMIT__ ? __BUILD_COMMIT__ : null,
};

const dateFormat = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

/** "Stand 3. Dez. 2026, 23:10 · a1b2c3d", in the user's own time zone. */
export function describeBuild(info: BuildInfo): string {
  if (!info.time) return 'Entwicklungsversion';
  const date = new Date(info.time);
  const text = Number.isNaN(date.getTime()) ? info.time : `Stand ${dateFormat.format(date)}`;
  return info.commit ? `${text} · ${info.commit}` : text;
}
