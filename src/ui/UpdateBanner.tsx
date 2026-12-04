import { useState } from 'react';
import type { UpdateService } from '../pwa/updates';
import { useStore } from '../utils/store';
import { Icon } from './icons';

/**
 * Notice when a new version of the app has arrived in the background: a small card under the top bar.
 * One row on wide screens; on phones the buttons get a row of their own, so no text has to wrap.
 */
export function UpdateBanner({ updates }: { updates: UpdateService }) {
  const ready = useStore(updates, (s) => s.state === 'ready');
  const [dismissed, setDismissed] = useState(false);
  if (!ready || dismissed) return null;
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <span className="update-banner-icon" aria-hidden="true">
        <Icon name="sparkle" />
      </span>
      <div className="update-banner-text">
        <strong>Neue Version verfügbar</strong>
        <span>Neu laden, um sie zu nutzen. Dein Plan bleibt erhalten.</span>
      </div>
      <div className="update-banner-actions">
        <button className="update-banner-later" onClick={() => setDismissed(true)} title="Die neue Version startet beim nächsten Öffnen">
          Später
        </button>
        <button className="primary" onClick={() => updates.applyUpdate()}>
          Neu laden
        </button>
      </div>
    </div>
  );
}
