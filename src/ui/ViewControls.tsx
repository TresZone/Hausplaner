import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LampMode, QualityLevel, QualitySetting, RenderMode } from '../viewer3d/renderSettings';
import { formatTime, SUNRISE, SUNSET } from '../viewer3d/daylight';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { dataUrlFile, deliverFile } from './deliverFile';
import { Icon } from './icons';

const MODES: readonly { mode: RenderMode; label: string; title: string }[] = [
  { mode: 'planning', label: 'Planung', title: 'Schlichte Farben, schnell – zum Planen' },
  { mode: 'realistic', label: 'Realistisch', title: 'Echte Materialien, Licht und Schatten' },
];

const LAMP_OPTIONS: readonly { value: LampMode; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'on', label: 'An' },
  { value: 'off', label: 'Aus' },
];

const QUALITY_OPTIONS: readonly { value: QualitySetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'low', label: 'Niedrig' },
  { value: 'medium', label: 'Mittel' },
  { value: 'high', label: 'Hoch' },
];

const QUALITY_NAMES: Record<QualityLevel, string> = { low: 'Niedrig', medium: 'Mittel', high: 'Hoch' };

/** Switch between the plain planning look and the realistic look (like map/satellite in map apps). */
export function RenderModeSwitch() {
  const { editor } = useServices();
  const renderMode = useStore(editor, (s) => s.renderMode);
  return (
    <div className="segmented mode-switch" data-tour="render-mode" role="radiogroup" aria-label="Darstellung">
      {MODES.map((option) => (
        <button
          key={option.mode}
          role="radio"
          aria-checked={renderMode === option.mode}
          className={renderMode === option.mode ? 'active' : undefined}
          onClick={() => editor.set({ renderMode: option.mode })}
          title={option.title}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Card with time of day, lamps and quality of the 3D view. */
export function LightSettingsCard({
  activeQuality,
  onClose,
  withMode = false,
}: {
  activeQuality: QualityLevel;
  onClose: () => void;
  /** Also offer Planung / Realistisch (while walking, where the switch at the top is hidden). */
  withMode?: boolean;
}) {
  const { editor } = useServices();
  const renderMode = useStore(editor, (s) => s.renderMode);
  const timeOfDay = useStore(editor, (s) => s.timeOfDay);
  const lampMode = useStore(editor, (s) => s.lampMode);
  const renderQuality = useStore(editor, (s) => s.renderQuality);
  const full = useStore(editor, s => s.viewMode === '3d');
  const herringbone = useStore(editor, s => s.herringbone);
  const furnished = useStore(editor, s => s.furnished);
  const ultra = useStore(editor, s => s.ultra);
  const ev = useStore(editor, s => s.exposureEV);
  const night = timeOfDay < SUNRISE + 0.5 || timeOfDay > SUNSET - 0.5;
  const planning = renderMode === 'planning';

  return (
    <div className="light-card" role="dialog" aria-label="Einstellungen der 3D-Ansicht">
      <div className="light-card-header">
        <strong>Licht &amp; Ansicht</strong>
        <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen">
          <Icon name="close" />
        </button>
      </div>
      {/* Always there while walking; in a narrow split view it replaces the switch above the 3D view (CSS) */}
      <div className={withMode ? 'card-mode' : 'card-mode optional'}>
        <RenderModeSwitch />
      </div>
      {planning && !withMode && (
        <p className="light-card-note">
          Tageszeit und Lampen wirken in der Darstellung <b>Realistisch</b>.{' '}
          <button className="link-button" onClick={() => editor.set({ renderMode: 'realistic' })}>
            Umschalten
          </button>
        </p>
      )}
      <label className="light-row">
        <span className="light-label">
          <Icon name={night ? 'moon' : 'sun'} size={18} /> Tageszeit
          <output className="light-value">{formatTime(timeOfDay)} Uhr</output>
        </span>
        <input
          type="range"
          min={0}
          max={23.75}
          step={0.25}
          value={timeOfDay}
          disabled={planning}
          onChange={(e) => editor.set({ timeOfDay: Number(e.target.value) })}
          aria-label="Tageszeit"
        />
      </label>
      <div className="light-row">
        <span className="light-label">
          <Icon name="lamp" size={18} /> Lampen
        </span>
        <div className="segmented small" role="radiogroup" aria-label="Lampen">
          {LAMP_OPTIONS.map((option) => (
            <button
              key={option.value}
              role="radio"
              aria-checked={lampMode === option.value}
              className={lampMode === option.value ? 'active' : undefined}
              disabled={planning}
              onClick={() => editor.set({ lampMode: option.value })}
              title={option.value === 'auto' ? 'Lampen gehen an, wenn es draußen dunkel wird' : undefined}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="light-row">
        <span className="light-label">
          <Icon name="sliders" size={18} /> Qualität
          {renderQuality === 'auto' && <output className="light-value">gerade: {QUALITY_NAMES[activeQuality]}</output>}
        </span>
        <div className="segmented small" role="radiogroup" aria-label="Qualität">
          {QUALITY_OPTIONS.map((option) => (
            <button
              key={option.value}
              role="radio"
              aria-checked={renderQuality === option.value}
              className={renderQuality === option.value ? 'active' : undefined}
              onClick={() => editor.set({ renderQuality: option.value, ultra:false })}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {full && !planning && <>
        <label className="light-row">
          <span className="light-label">Belichtung <output className="light-value">{ev.toFixed(1)} EV</output></span>
          <input type="range" min={-1.5} max={1.5} step={0.1} value={ev} aria-label="Belichtung" onChange={e=>editor.set({exposureEV:Number(e.target.value)})} />
        </label>
        <label className="visit-option"><input type="checkbox" checked={herringbone} onChange={e=>editor.set({herringbone:e.target.checked})} /> Eichenparkett in Fischgrät</label>
        <label className="visit-option"><input type="checkbox" checked={furnished} onChange={e=>editor.set({furnished:e.target.checked})} /> Wohnlich einrichten</label>
        {!window.matchMedia('(any-pointer: coarse)').matches && !/Quest|OculusBrowser/i.test(navigator.userAgent) &&
          <label className="visit-option"><input type="checkbox" checked={ultra} onChange={e=>editor.set({ultra:e.target.checked, renderQuality:'high'})} /> Ultra · 2K-Holz und feinere Schatten</label>}
      </>}
      <p className="light-card-note">
        „Auto“ wählt passend zum Gerät und schaltet herunter, wenn die Bewegung ruckelt.
      </p>
    </div>
  );
}

type PhotoFormat = 'view' | '16:9' | '4:3' | '1:1';
const FORMATS: readonly { value: PhotoFormat; label: string }[] = [
  { value: 'view', label: 'Ansicht' },
  { value: '16:9', label: '16:9' },
  { value: '4:3', label: '4:3' },
  { value: '1:1', label: '1:1' },
];

/** Pixel size of a photo: long side 2560 px (1600 px on phones and tablets). */
export function photoSize(format: PhotoFormat, viewWidth: number, viewHeight: number, compact: boolean) {
  const longSide = compact ? 1600 : 2560;
  const ratio =
    format === '16:9' ? 16 / 9 : format === '4:3' ? 4 / 3 : format === '1:1' ? 1 : Math.max(0.2, viewWidth / Math.max(1, viewHeight));
  return ratio >= 1
    ? { width: longSide, height: Math.round(longSide / ratio) }
    : { width: Math.round(longSide * ratio), height: longSide };
}

/** Full-screen dialog that takes a still image in the best quality and lets the user save it. */
export function PhotoDialog({
  capture,
  trace,
  onClose,
}: {
  trace?: (format: PhotoFormat, signal: AbortSignal, progress:(value:number)=>void)=>Promise<string>;
  capture: (format: PhotoFormat) => Promise<string>;
  onClose: () => void;
}) {
  const services = useServices();
  const { editor } = services;
  const renderMode = useStore(editor, (s) => s.renderMode);
  const [format, setFormat] = useState<PhotoFormat>('view');
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const request = useRef(0);
  const [progress,setProgress] = useState<number|null>(null);
  const [traced,setTraced] = useState(false);
  const job = useRef<AbortController|null>(null);
  useEffect(()=>()=>{job.current?.abort();},[]);
  const startTrace = async () => {
    if (!trace || busy) return;
    job.current = new AbortController();
    const signal = job.current.signal;
    setProgress(0);
    setBusy(true);
    try {
      const url = await trace(format,signal,setProgress);
      if (!signal.aborted) { setImage(url); setTraced(true); }
    } catch (e) {
      if (!signal.aborted) {
        console.warn(e);
        editor.notify('Path Tracing konnte nicht starten. Das Schnellfoto bleibt verfügbar.', 'error');
      }
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  useEffect(() => {
    setTraced(false);
    const id = ++request.current;
    setBusy(true);
    capture(format)
      .then((url) => {
        if (id === request.current) setImage(url);
      })
      .catch((error: unknown) =>
        editor.notify(
          error instanceof Error && error.name === 'GraphicsContextLostError'
            ? 'Das Foto war für dieses Gerät zu aufwendig. Versuche es gleich noch einmal.'
            : 'Das Foto konnte nicht erstellt werden.',
          'error',
        ),
      )
      .finally(() => {
        if (id === request.current) setBusy(false);
      });
  }, [capture, editor, format]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    if (!image) return;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const name = `hausplaner-foto-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.png`;
    // Phones: the "Datei ist fertig" sheet (share / long-press) instead of a download that may silently fail
    if (deliverFile(services, await dataUrlFile(image, name))) editor.notify('Foto gespeichert');
  };

  // Rendered into <body>: inside the 3D pane, its fade-in animation keeps the pane a separate layer, and on
  // phones the tool bar and the bottom sheet were drawn over the dialog (the "Speichern" button was hidden).
  return createPortal(
    <div className="photo-dialog" role="dialog" aria-modal="true" aria-label="Fotomodus">
      <div className="photo-header">
        <strong>
          <Icon name="photo" size={20} /> Foto
        </strong>
        <div className="segmented small" role="radiogroup" aria-label="Format">
          {FORMATS.map((option) => (
            <button
              key={option.value}
              role="radio"
              disabled={progress !== null}
              aria-checked={format === option.value}
              className={format === option.value ? 'active' : undefined}
              onClick={() => setFormat(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Fotomodus schließen" title="Schließen (Esc)">
          <Icon name="close" />
        </button>
      </div>
      <div className="photo-stage">
        {image && <img src={image} alt="Foto der aktuellen 3D-Ansicht" className={busy ? 'stale' : undefined} />}
        {busy && <div className="photo-busy">{progress===null ? 'Foto wird berechnet …' : <>Path Tracing · {progress} % <progress max={100} value={progress}/></>}</div>}
      </div>
      <div className="photo-footer">
        {trace && renderMode==='realistic' && !traced && (progress === null ?
          <button disabled={busy} onClick={()=>void startTrace()}>Path Tracing · Beta</button> :
          <button onClick={()=>job.current?.abort()}>Abbrechen</button>)}
        <span className="photo-tip">
          {renderMode === 'planning'
            ? 'Tipp: In der Darstellung „Realistisch“ wirkt das Foto deutlich echter.'
            : traced ? 'Architekturfoto · 48 Lichtproben je Pixel' : 'Schnellfoto der aktuellen Ansicht'}
        </span>
        <button className="primary" onClick={() => void save()} disabled={!image || busy}>
          <Icon name="download" />
          Speichern
        </button>
      </div>
    </div>,
    document.body,
  );
}

export type { PhotoFormat };
