import type { UpdateService } from '../pwa/updates';
import { APP_VERSION, versionName } from '../pwa/version';
import { useStore } from '../utils/store';
import { Icon } from './icons';

/**
 * Notice when a new version of the app has arrived in the background. Normally a small card under the top bar
 * (one row on wide screens; on phones the buttons get a row of their own, so no text has to wrap). On the
 * welcome screen it sits at the bottom of the welcome card instead (`inline`), so it hides neither the logo nor
 * the choices.
 */
export function UpdateBanner({
  updates,
  dismissed,
  onDismiss,
  inline = false,
}: {
  updates: UpdateService;
  /** "Später" was chosen: the notice stays away until the next start. */
  dismissed: boolean;
  onDismiss: () => void;
  inline?: boolean;
}) {
  const ready = useStore(updates, (s) => s.state === 'ready');
  const version = useStore(updates, (s) => s.newVersion);
  if (!ready || dismissed) return null;
  return (
    <div className={`update-banner${inline ? ' inline' : ''}`} role="status" aria-live="polite">
      <span className="update-banner-icon" aria-hidden="true">
        <Icon name="sparkle" />
      </span>
      <div className="update-banner-text">
        <strong>{version ? `Version ${versionName(version)} verfügbar` : 'Neue Version verfügbar'}</strong>
        <span>Neu laden, um sie zu nutzen. Dein Plan bleibt erhalten.</span>
      </div>
      <div className="update-banner-actions">
        <button className="update-banner-later" onClick={onDismiss} title="Die neue Version startet beim nächsten Öffnen">
          Später
        </button>
        <button className="primary" onClick={() => updates.applyUpdate()}>
          Neu laden
        </button>
      </div>
    </div>
  );
}

/** Small line at the bottom of the welcome screen: the version that runs, and the new one if there is one. */
export function VersionLine({ updates, version = APP_VERSION }: { updates: UpdateService; version?: string | null }) {
  const ready = useStore(updates, (s) => s.state === 'ready');
  const next = useStore(updates, (s) => s.newVersion);
  if (!version) return null;
  return (
    <p className="welcome-version">
      Version {versionName(version)}
      {ready && next && next !== version && <b> · Neu: {versionName(next)}</b>}
    </p>
  );
}
