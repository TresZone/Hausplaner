import { useState } from 'react';
import type { UpdateService } from '../pwa/updates';
import { useStore } from '../utils/store';
import { Icon } from './icons';

/** Small notice when a new version of the app has arrived in the background. */
export function UpdateBanner({ updates }: { updates: UpdateService }) {
  const ready = useStore(updates, (s) => s.state === 'ready');
  const [dismissed, setDismissed] = useState(false);
  if (!ready || dismissed) return null;
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <span>Neue Version verfügbar</span>
      <button className="primary" onClick={() => updates.applyUpdate()}>
        Neu laden
      </button>
      <button className="icon-button" onClick={() => setDismissed(true)} aria-label="Später" title="Später (die neue Version startet beim nächsten Öffnen)">
        <Icon name="close" />
      </button>
    </div>
  );
}
