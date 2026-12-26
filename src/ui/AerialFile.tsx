import { useState } from 'react';
import type { EditorServices } from '../editor2d/actions';
import { aerialDownloadUrl, openAerialFile } from '../editor2d/aerialLoader';
import { useStore } from '../utils/store';
import { isAppleMobile } from './deliverFile';
import { Icon } from './icons';

/** Opens a file dialog for one picture; null if the user cancels. */
function pickPicture(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/**
 * The way to the aerial photo when the map server refuses the device: the browser downloads the picture through a
 * plain link (the second server refuses requests from other websites, as for the ground heights) and the user
 * opens the file. Shown only while the photo could not be loaded.
 */
export function AerialFile({
  services,
  apple = typeof navigator !== 'undefined' && isAppleMobile(navigator),
}: {
  services: EditorServices;
  apple?: boolean;
}) {
  const failed = useStore(services.editor, (s) => s.showAerial && s.aerialStatus === 'failed');
  const [downloaded, setDownloaded] = useState(false);
  const url = useStore(services.project, () => aerialDownloadUrl(services));
  if (!failed || !url) return null;

  const open = async () => {
    const file = await pickPicture();
    if (file) await openAerialFile(services, file);
  };

  return (
    <div className="aerial-file">
      <p className="note">Der Kartenserver gibt deinem Gerät das Luftbild gerade nicht. Als Datei bekommst du es trotzdem, wie die Geländehöhen:</p>
      <ol className="wizard-actions">
        <li>
          <a
            className={`button-link${downloaded ? '' : ' primary'}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setDownloaded(true)}
          >
            <Icon name="download" />
            1. Luftbild herunterladen
          </a>
        </li>
        <li>
          <button className={downloaded ? 'primary' : undefined} onClick={() => void open()}>
            <Icon name="file" />
            2. Bild öffnen
          </button>
        </li>
      </ol>
      <p className="note">
        {apple
          ? 'Safari zeigt das Bild in einem neuen Tab. Tippe dort auf Teilen › „In Dateien sichern“. Zurück im Hausplaner: „2. Bild öffnen“ › Datei auswählen › „he_dop20.jpeg“ (bei mehreren die neueste).'
          : 'Zeigt der Browser das Bild nur an, speichere es mit Rechtsklick oder langem Drücken. Die Datei heißt „he_dop20.jpeg“ (bei mehreren die neueste).'}
      </p>
    </div>
  );
}
