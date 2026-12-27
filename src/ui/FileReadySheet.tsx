import { useEffect, useMemo, useState } from 'react';
import { downloadBlob } from '../io/download';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { Info } from './Info';

const sizeFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const fileSize = (bytes: number) =>
  bytes >= 1_048_576 ? `${sizeFormat.format(bytes / 1_048_576)} MB` : `${sizeFormat.format(Math.max(1, bytes / 1024))} KB`;

/**
 * "Datei ist fertig" (phones and tablets): share the file via the system share sheet ("In Dateien sichern",
 * "Bild sichern", AirDrop, Mail …), download it, or keep an image by pressing it long.
 */
export function FileReadySheet() {
  const services = useServices();
  const file = useStore(services.editor, (s) => s.readyFile);
  const [note, setNote] = useState<string | null>(null);
  const url = useMemo(() => (file ? URL.createObjectURL(file.blob) : null), [file]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  useEffect(() => setNote(null), [file]);

  const shareFile = useMemo(
    () => (file ? new File([file.blob], file.name, { type: file.blob.type || 'application/octet-stream' }) : null),
    [file],
  );
  const canShare = useMemo(() => {
    if (!shareFile || typeof navigator.share !== 'function') return false;
    try {
      return navigator.canShare ? navigator.canShare({ files: [shareFile] }) : false;
    } catch {
      return false;
    }
  }, [shareFile]);

  if (!file || !url || !shareFile) return null;
  const close = () => services.editor.set({ readyFile: null });
  const image = file.blob.type.startsWith('image/');

  const share = async () => {
    try {
      await navigator.share({ files: [shareFile], title: file.name });
      close();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return; // closed the share sheet
      setNote('Teilen ist hier nicht möglich. Versuche „Herunterladen“ oder öffne den Hausplaner in Safari bzw. Chrome.');
    }
  };

  return (
    <div className="dialog-backdrop file-ready-backdrop" onPointerDown={(event) => event.target === event.currentTarget && close()}>
      <div className="export-dialog file-ready" role="dialog" aria-modal="true" aria-labelledby="file-ready-title">
        <div className="export-header">
          <h2 id="file-ready-title">
            <Icon name="check" size={20} /> Datei ist fertig
          </h2>
          <button className="icon-button" onClick={close} aria-label="Schließen" title="Schließen">
            <Icon name="close" />
          </button>
        </div>
        <div className="export-body">
          <p className="file-ready-name">
            <strong>{file.name}</strong> · {fileSize(file.blob.size)}
            <Info label="Datei sichern">
              {canShare
                ? 'Im Teilen-Menü findest du „In Dateien sichern“, „Bild sichern“, Mail, AirDrop usw.'
                : 'Falls nichts passiert: In der Vorschau mancher Apps sind Downloads gesperrt. Öffne den Hausplaner dann in Safari oder Chrome.'}
            </Info>
          </p>
          {image && (
            <>
              <img className="file-ready-image" src={url} alt={file.name} />
              <p className="file-ready-hint">Oder das Bild lange drücken und sichern.</p>
            </>
          )}
          <div className="file-ready-actions">
            {canShare && (
              <button className="primary" onClick={() => void share()}>
                <Icon name="export" />
                Teilen / Sichern …
              </button>
            )}
            <button className={canShare ? undefined : 'primary'} onClick={() => downloadBlob(file.blob, file.name)}>
              <Icon name="download" />
              Herunterladen
            </button>
          </div>
          {note && (
            <p className="file-ready-hint warning" role="alert">
              {note}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
