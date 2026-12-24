import { Store } from '../utils/store';
import { installedVersion } from './version';

/**
 * Looking for a new version of the installed app.
 *
 * How updates work: every build produces a new sw.js (new cache name). The browser compares it with the
 * installed one when the app starts or when update() is called. A new service worker downloads the new
 * files, activates itself (skipWaiting + clients.claim, see serviceWorkerPlugin.ts) and the page receives
 * "controllerchange". The page that is open still runs the old code until it is reloaded, so the app
 * then offers "Neu laden".
 */
export type UpdateState =
  /** Dev server, single-file build or a browser without service workers: nothing to check. */
  | 'unavailable'
  | 'idle'
  | 'checking'
  /** Checked: this is the newest version. */
  | 'latest'
  /** A new version is installed and becomes active after reloading. */
  | 'ready'
  | 'offline'
  | 'error';

export interface UpdateStatus {
  readonly state: UpdateState;
  /** Time of the last successful check (ms since 1970), null before the first one. */
  readonly lastChecked: number | null;
  /** Number of the version that is ready, null while unknown. */
  readonly newVersion: string | null;
}

/** The parts of a ServiceWorkerRegistration that are used here (smaller, so tests can fake it). */
export interface UpdateRegistration {
  readonly installing: ServiceWorkerLike | null;
  readonly waiting: ServiceWorkerLike | null;
  update(): Promise<unknown>;
}

export interface ServiceWorkerLike {
  readonly state: string;
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

/** The parts of navigator.serviceWorker that are used here. */
export interface UpdateContainer {
  readonly controller: unknown;
  getRegistration(): Promise<UpdateRegistration | undefined>;
  addEventListener(type: 'controllerchange', listener: () => void): void;
}

export interface UpdateEnvironment {
  readonly container: UpdateContainer | null;
  readonly reload: () => void;
  readonly isOnline: () => boolean;
  readonly now: () => number;
  /** Number of the version whose files are installed. */
  readonly installedVersion?: () => Promise<string | null>;
}

/** A new worker counts as "arrived" once it is activated (or gave up). Give up waiting after this. */
const INSTALL_TIMEOUT_MS = 60_000;
/** Check again when the app comes back to the foreground, at most this often. */
const AUTO_CHECK_INTERVAL_MS = 60 * 60 * 1000;

export class UpdateService extends Store<UpdateStatus> {
  private hadController: boolean;

  constructor(private readonly env: UpdateEnvironment) {
    super({ state: env.container ? 'idle' : 'unavailable', lastChecked: null, newVersion: null });
    const container = env.container;
    this.hadController = Boolean(container?.controller);
    container?.addEventListener('controllerchange', () => {
      // The very first install also "changes" the controller (from none): that is not an update.
      if (this.hadController) {
        this.set({ state: 'ready' });
        this.readVersion();
      }
      this.hadController = true;
    });
  }

  /** Asks the server for a new version. Resolves when the result is known. */
  async check(): Promise<UpdateState> {
    const container = this.env.container;
    if (!container) return 'unavailable';
    if (this.get().state === 'ready') return 'ready';
    this.set({ state: 'checking' });
    try {
      const registration = await container.getRegistration();
      if (!registration) throw new Error('No service worker registered');
      await registration.update();
      const incoming = registration.installing ?? registration.waiting;
      if (incoming) await waitUntilSettled(incoming);
      // A new version: "controllerchange" has set "ready" already (or will in a moment)
      const found = incoming !== null && incoming.state !== 'redundant';
      if (found) this.hadController = true;
      const state: UpdateState = found || this.get().state === 'ready' ? 'ready' : 'latest';
      this.set({ state, lastChecked: this.env.now() });
      if (state === 'ready') this.readVersion();
      return state;
    } catch {
      const state: UpdateState = this.env.isOnline() ? 'error' : 'offline';
      this.set({ state });
      return state;
    }
  }

  /** Which version arrived? The worker that brought it answers with its own files. */
  private readVersion(): void {
    void this.env.installedVersion?.().then((newVersion) => {
      if (newVersion) this.set({ newVersion });
    });
  }

  /** Reloads the page so the new version runs (the plan is saved automatically when the page is left). */
  applyUpdate(): void {
    this.env.reload();
  }

  /**
   * Installed apps on phones often stay open for days. Look for a new version whenever the app comes
   * back to the foreground (at most once an hour). Returns a function that stops it.
   */
  startAutoCheck(): () => void {
    if (!this.env.container || typeof document === 'undefined') return () => undefined;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const { lastChecked, state } = this.get();
      if (state === 'checking' || state === 'ready') return;
      if (lastChecked !== null && this.env.now() - lastChecked < AUTO_CHECK_INTERVAL_MS) return;
      void this.check().then((result) => {
        // A silent check should not leave "Keine Verbindung" or errors behind in the settings
        if (result === 'offline' || result === 'error' || result === 'latest') this.set({ state: 'idle' });
      });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }
}

function waitUntilSettled(worker: ServiceWorkerLike): Promise<void> {
  if (worker.state === 'activated' || worker.state === 'redundant') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      worker.removeEventListener('statechange', onChange);
      resolve();
    };
    const onChange = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') done();
    };
    const timer = setTimeout(done, INSTALL_TIMEOUT_MS);
    worker.addEventListener('statechange', onChange);
  });
}

/** The update service for this page: real service worker in the built app, "unavailable" otherwise. */
export function createUpdateService(): UpdateService {
  const supported =
    import.meta.env.PROD &&
    import.meta.env.MODE !== 'single' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    location.protocol.startsWith('http');
  return new UpdateService({
    container: supported ? (navigator.serviceWorker as unknown as UpdateContainer) : null,
    reload: () => window.location.reload(),
    isOnline: () => navigator.onLine,
    now: () => Date.now(),
    installedVersion,
  });
}
