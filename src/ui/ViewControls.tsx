import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LampMode, QualityLevel, QualitySetting, RenderMode } from '../viewer3d/renderSettings';
import { isHandheld } from '../utils/device';
import { formatTime } from '../viewer3d/daylight';
import { compassName } from '../model/solar';
import { DAYS_PER_YEAR, dayOfYear, resolveSunDate, sunAt, sunPlace, sunTimes } from '../model/sun';
import { useStore } from '../utils/store';
import { activeFloor } from '../editor2d/actions';
import { useServices } from './AppContext';
import { decorSummary } from './DecorSection';
import { dataUrlFile, deliverFile } from './deliverFile';
import { Icon } from './icons';
import { Info } from './Info';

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

const DESKTOP_QUALITY_OPTIONS = [...QUALITY_OPTIONS, { value: 'ultra', label: 'Ultra' }] as const;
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

/** Typical days for the sun; spring and autumn are alike. */
const SUN_DAYS: readonly { day: number | null; label: string; title: string }[] = [
  { day: null, label: 'Heute', title: 'Das heutige Datum, jeden Tag neu' },
  { day: 79, label: 'Frühling', title: '20. März, Tag und Nacht gleich lang (im Herbst am 23. September ebenso)' },
  { day: 172, label: 'Sommer', title: '21. Juni, längster Tag' },
  { day: 355, label: 'Winter', title: '21. Dezember, kürzester Tag' },
];

const dateFormat = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' });

/** Time of day and date of the sun, and where it stands then at the place of the plot. */
function SunSettings({ disabled }: { disabled: boolean }) {
  const { editor, project } = useServices();
  const timeOfDay = useStore(editor, (s) => s.timeOfDay);
  const sunDay = useStore(editor, (s) => s.sunDay);
  const site = useStore(project, (s) => s.project.site);
  const date = resolveSunDate(sunDay);
  const place = sunPlace(site);
  const sun = sunAt(date, timeOfDay, place);
  const { sunrise, sunset } = sunTimes(date, place);
  const up = timeOfDay >= sunrise && timeOfDay <= sunset;
  return (
    <>
      <label className="light-row">
        <span className="light-label">
          <Icon name={up ? 'sun' : 'moon'} size={18} /> Tageszeit
          <output className="light-value">{formatTime(timeOfDay)} Uhr</output>
        </span>
        <input
          type="range"
          min={0}
          max={23.75}
          step={0.25}
          value={timeOfDay}
          disabled={disabled}
          onChange={(e) => editor.set({ timeOfDay: Number(e.target.value) })}
          aria-label="Tageszeit"
        />
      </label>
      <div className="light-row">
        <span className="light-label">
          <Icon name="calendar" size={18} /> Datum
          <output className="light-value">
            {dateFormat.format(new Date(date.year, date.month - 1, date.day))}
            {sunDay === null && ' (heute)'}
          </output>
        </span>
        <input
          type="range"
          min={1}
          max={DAYS_PER_YEAR}
          step={1}
          value={dayOfYear(date)}
          disabled={disabled}
          onChange={(e) => editor.set({ sunDay: Number(e.target.value) })}
          aria-label="Datum"
        />
        <div className="segmented small sun-days" role="radiogroup" aria-label="Datum wählen">
          {SUN_DAYS.map((option) => (
            <button
              key={option.label}
              role="radio"
              aria-checked={sunDay === option.day}
              className={sunDay === option.day ? 'active' : undefined}
              disabled={disabled}
              onClick={() => editor.set({ sunDay: option.day })}
              title={option.title}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {!disabled && (
        <div className="heading-row light-card-note">
          <span>
            {up ? `Sonne im ${compassName(sun.azimuth)}en, ${Math.max(0, Math.round(sun.elevation))}° hoch` : 'Die Sonne ist untergegangen'}
          </span>
          <Info label="Sonnenstand">
            Aufgang {formatTime(sunrise)}, Untergang {formatTime(sunset)} Uhr.{' '}
            {site.geo ? 'Ort und Norden kommen vom Grundstück.' : 'Ohne geladenes Grundstück gilt: oben im Plan ist Norden.'}
          </Info>
        </div>
      )}
    </>
  );
}

/** Line that leads to the decoration and says how much of the storey has some. */
function DecorLink({ onOpen }: { onOpen: () => void }) {
  const services = useServices();
  useStore(services.project, (s) => s.project);
  useStore(services.editor, (s) => s.activeFloorId);
  return (
    <button type="button" className="decor-link" onClick={onOpen} title="Räume dekorieren">
      <Icon name="decor" size={18} /> Deko
      <span className="light-value">{decorSummary(activeFloor(services))}</span>
      <Icon name="chevronRight" size={18} />
    </button>
  );
}

/** Card with decoration, date, time of day, lamps and quality of the 3D view. */
export function LightSettingsCard({
  activeQuality,
  onClose,
  onDecor,
  withMode = false,
}: {
  activeQuality: QualityLevel;
  onClose: () => void;
  /** Turns to the decoration of the rooms; without it the card has no line for it. */
  onDecor?: () => void;
  /** Also offer Planung / Realistisch (when walking from the split view). */
  withMode?: boolean;
}) {
  const { editor } = useServices();
  const renderMode = useStore(editor, (s) => s.renderMode);
  const lampMode = useStore(editor, (s) => s.lampMode);
  const renderQuality = useStore(editor, (s) => s.renderQuality);
  const full = useStore(editor, s => s.viewMode === '3d');
  const ultra = useStore(editor, s => s.ultra);
  const planning = renderMode === 'planning';
  const desktop = full && !planning && !isHandheld();
  const choices = desktop ? DESKTOP_QUALITY_OPTIONS : QUALITY_OPTIONS;
  const selected = desktop && ultra && renderQuality === 'high' ? 'ultra' : renderQuality;

  return (
    <div className="light-card" role="dialog" aria-label="Einstellungen der 3D-Ansicht">
      <div className="light-card-header">
        <strong>{onDecor ? 'Einstellungen' : 'Licht & Ansicht'}</strong>
        <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen">
          <Icon name="close" />
        </button>
      </div>
      {onDecor && <DecorLink onOpen={onDecor} />}
      {/* Keep the mode switch accessible in narrow split views */}
      <div className={withMode ? 'card-mode' : 'card-mode optional'}>
        <RenderModeSwitch />
      </div>
      {planning && !withMode && (
        <p className="light-card-note">
          Licht wirkt nur in „Realistisch“.{' '}
          <button className="link-button" onClick={() => editor.set({ renderMode: 'realistic' })}>
            Umschalten
          </button>
        </p>
      )}
      <SunSettings disabled={planning} />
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
          <Icon name="sliders" size={18} /> Detailgrad
          <Info label="Detailgrad">„Auto“ wählt passend zum Gerät und schaltet herunter, wenn die Bewegung ruckelt.</Info>
          {renderQuality === 'auto' && <output className="light-value">gerade: {QUALITY_NAMES[activeQuality]}</output>}
        </span>
        <div className="segmented small detail-level" role="radiogroup" aria-label="Detailgrad">
          {choices.map(({ value, label }) => (
            <button
              key={value}
              role="radio"
              aria-checked={selected === value}
              className={selected === value ? 'active' : undefined}
              onClick={() => editor.set({ renderQuality: value === 'ultra' ? 'high' : value, ultra: value === 'ultra' })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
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
            ? 'In „Realistisch“ wirkt das Foto echter.'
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
