import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../ui/AppContext';
import { useStore } from '../utils/store';
import { FloorBar } from '../ui/FloorBar';
import { Icon } from '../ui/icons';
import { COMPACT_QUERY } from '../ui/preferences';
import { LightSettingsCard, PhotoDialog, type PhotoFormat, photoSize, RenderModeSwitch } from '../ui/ViewControls';
import type { QualityLevel } from './renderSettings';
import { Joystick } from './Joystick';
import { Viewer3D } from './Viewer3D';
import type { WalkStatus } from './walk/WalkMode';
import { isStandaloneHeadset, isVRSupported } from './xr/vrSupport';
import { loadVRMirror, saveVRMirror } from '../ui/preferences';
import { VR_HELP_LINES } from './xr/vrScenery';
import { type VRInfo, VR_INFO_IDLE } from './xr/vrLoading';

const IDLE: WalkStatus = { active: false, locked: false, touch: false };

/** React wrapper around the Three.js viewer plus the overlays for orbit and walk mode. */
export function Viewer3DView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer3D | null>(null);
  const services = useServices();
  const [loading,setLoading] = useState<{percent:number;label:string}|null>(null);
  const [walk, setWalk] = useState<WalkStatus>(IDLE);
  const [vrSupported, setVRSupported] = useState(false);
  const [vrActive, setVRActive] = useState(false);
  const [vrStarting, setVRStarting] = useState(false);
  const [vrInfo, setVRInfo] = useState<VRInfo>(VR_INFO_IDLE);
  const [vrMirror, setVRMirror] = useState(loadVRMirror);
  const [lightOpen, setLightOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [activeQuality, setActiveQuality] = useState<QualityLevel>('high');
  const wholeHouse = useStore(services.editor, (s) => s.wholeHouse);
  const photoPending = useStore(services.editor, (s) => s.photoPending);
  const viewMode = useStore(services.editor, (s) => s.viewMode);

  // "Foto" in the export dialog: open the photo dialog as soon as the 3D view is there
  useEffect(() => {
    if (!photoPending) return;
    services.editor.set({ photoPending: false });
    setLightOpen(false);
    setPhotoOpen(true);
  }, [photoPending, services]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let viewer: Viewer3D;
    try {
      viewer = new Viewer3D(container, services, setWalk, setVRActive, setVRInfo, setLoading);
    } catch (error) {
      console.error(error);
      services.editor.set({viewMode:'2d', walking:false, photoPending:false});
      services.editor.notify('3D konnte nicht starten. Prüfe, ob WebGL verfügbar ist. Dein Plan bleibt geöffnet.', 'error');
      return;
    }
    viewer.setVRMirror(loadVRMirror());
    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
      setWalk(IDLE);
      setVRActive(false);
      setVRInfo(VR_INFO_IDLE);
    };
  }, [services]);

  // VR button only when the browser finds a headset (checked again when one is plugged in or out)
  useEffect(() => {
    let alive = true;
    const check = () => void isVRSupported().then((supported) => alive && setVRSupported(supported));
    check();
    const xr = navigator.xr;
    xr?.addEventListener('devicechange', check);
    return () => {
      alive = false;
      xr?.removeEventListener('devicechange', check);
    };
  }, []);

  const startVR = () => {
    const viewer = viewerRef.current;
    if (!viewer || vrStarting) return;
    setLightOpen(false);
    setVRStarting(true);
    viewer
      .startVR()
      .catch(() => services.editor.notify('VR konnte nicht starten. Ist die Brille verbunden und Quest Link aktiv?', 'error'))
      .finally(() => setVRStarting(false));
  };

  /** The headset woke up with a black picture: a new session (the click allows starting one). */
  const restartVR = () => {
    const viewer = viewerRef.current;
    if (!viewer || vrStarting) return;
    setVRStarting(true);
    viewer
      .restartVR()
      .catch(() => services.editor.notify('VR konnte nicht neu starten. Ist die Brille wach und verbunden?', 'error'))
      .finally(() => setVRStarting(false));
  };

  const toggleVRMirror = (on: boolean) => {
    setVRMirror(on);
    saveVRMirror(on);
    viewerRef.current?.setVRMirror(on);
  };

  // Keep the "Auto (gerade: …)" label current while the card is open
  useEffect(() => {
    if (!lightOpen) return;
    const update = () => setActiveQuality(viewerRef.current?.activeQuality ?? 'high');
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [lightOpen]);

  const capture = useCallback(async (format: PhotoFormat) => {
    const viewer = viewerRef.current;
    const container = containerRef.current;
    if (!viewer || !container) throw new Error('3D view not ready');
    const compact = window.matchMedia(COMPACT_QUERY).matches || window.matchMedia('(pointer: coarse)').matches;
    const size = photoSize(format, container.clientWidth, container.clientHeight, compact);
    // Phones and tablets (also an iPad with a trackpad) reload the page when a photo needs too much memory
    const lowMemory = compact || window.matchMedia('(any-pointer: coarse)').matches;
    // The busy line and "wird berechnet" show before the (blocking) render starts
    return services.editor.busy.run(() => viewer.capturePhoto({ ...size, lowMemory }));
  }, [services]);
  const trace = useCallback(async (format: PhotoFormat, signal: AbortSignal, progress: (value:number)=>void) => {
    const viewer = viewerRef.current, container = containerRef.current;
    if (!viewer || !container) throw Error('3D ist nicht verfügbar.');
    return viewer.tracePhoto(photoSize(format,container.clientWidth,container.clientHeight,false), signal, progress);
  }, []);
  const closePhoto = useCallback(() => setPhotoOpen(false), []);

  const startWalk = (pointerType: string) => {
    const touch = pointerType === 'touch' || pointerType === 'pen' || window.matchMedia('(pointer: coarse)').matches;
    viewerRef.current?.startWalk(touch);
  };

  return (
    <div className={`viewer3d${walk.active || vrActive ? ' walking' : ''}`} data-tour="view3d">
      <div ref={containerRef} className="viewer3d-canvas" />

      {loading && viewMode === '3d' && !vrActive && (
        <div className="visit-loading" role="status">
          <div className="visit-progress">
            <svg viewBox="0 0 240 110" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
              <g opacity=".35"><path d="M5 96h230M38 27h168M25 42h195M63 14v90m107-94v94M17 79h209"/></g>
              <path d="M38 96V57l50-35 50 35v39H38Zm50-74 70-8 49 32v37l-69 13V57l69-11M56 96V64h24v32m10-30h31v17H90zM149 63l46-8v22l-46 8zM164 60v22m15-24v21" strokeWidth="1.7"/>
              <path d="M29 63l59-41 56 39m-6-4 77-12M23 96h125" stroke="#f4c888" strokeWidth="2"/>
            </svg>
            <h2>Deine Hausbesichtigung</h2>
            <div className="visit-stage"><span>{loading.label}</span><b>{loading.percent} %</b></div>
            <progress aria-label="Besichtigung vorbereiten" max={100} value={loading.percent} />
            <button onClick={()=>services.editor.showView('split')}>Zurück zu Beides</button>
          </div>
        </div>
      )}

      {vrActive && (
        <div className="walk-card vr-card" role="dialog" aria-label="VR">
          <strong>VR läuft</strong>
          <p>Setz die Brille auf. Die Bedienung steht auch an deiner linken Hand.</p>
          {vrInfo.preparing !== null && (
            <div className="vr-status" role="status">
              <span>Haus wird für die Brille vorbereitet … {Math.round(vrInfo.preparing * 100)} %</span>
              <progress max={100} value={Math.round(vrInfo.preparing * 100)} aria-label="Vorbereitung für VR" />
            </div>
          )}
          {vrInfo.noTracking && (
            <p className="vr-status warning" role="status">
              Die Brille meldet sich noch nicht. Ist sie aufgesetzt und läuft die Verbindung zum PC (z. B. Virtual Desktop oder
              Quest Link)? Hilft das nicht: „VR beenden“ und noch einmal starten.
            </p>
          )}
          {vrInfo.error && (
            <p className="vr-status warning" role="alert">
              Fehler in VR: {vrInfo.error}
            </p>
          )}
          {vrInfo.paused && (
            <p className="vr-status warning" role="status">
              Die Brille schläft oder zeigt kein Bild mehr. Setz sie wieder auf. Bleibt das Bild schwarz: „VR neu starten“.
              Nach 30 Sekunden ohne Bild beendet die App VR von selbst.
            </p>
          )}
          <ul className="keys">
            {VR_HELP_LINES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {!isStandaloneHeadset(navigator.userAgent) && (
            <label className="claude-check">
              <input type="checkbox" checked={vrMirror} onChange={(event) => toggleVRMirror(event.target.checked)} />
              <span>Bild der Brille hier am Monitor zeigen (etwas mehr Grafiklast)</span>
            </label>
          )}
          <div className="walk-card-actions">
            {vrInfo.paused && (
              <button onClick={restartVR} disabled={vrStarting}>
                <Icon name="vr" />
                VR neu starten
              </button>
            )}
            <button className="primary" onClick={() => viewerRef.current?.stopVR()}>
              <Icon name="exit" />
              VR beenden
            </button>
          </div>
        </div>
      )}

      {!walk.active && !vrActive && (
        <div className="viewer3d-topbar">
          <RenderModeSwitch />
          <div className="viewer3d-topbar-actions">
            <button
              className={`icon-button floating${wholeHouse ? ' on' : ''}`}
              onClick={() => services.editor.set({ wholeHouse: !wholeHouse })}
              title={wholeHouse ? 'Haus am gewählten Geschoss aufschneiden' : 'Ganzes Haus mit Dach zeigen'}
              aria-label="Ganzes Haus mit Dach"
              aria-pressed={wholeHouse}
            >
              <Icon name="roof" />
            </button>
            <button
              className={`icon-button floating${lightOpen ? ' on' : ''}`}
              onClick={() => setLightOpen((open) => !open)}
              title="Einstellungen: Tageszeit, Lampen, Detailgrad"
              aria-label="Einstellungen der 3D-Ansicht"
              aria-expanded={lightOpen}
            >
              <Icon name="gear" />
            </button>
            <button
              className="icon-button floating"
              onClick={() => {
                setLightOpen(false);
                setPhotoOpen(true);
              }}
              title="Foto der aktuellen Ansicht"
              aria-label="Fotomodus"
              data-tour="photo"
            >
              <Icon name="photo" />
            </button>
          </div>
          {lightOpen && <LightSettingsCard activeQuality={activeQuality} onClose={() => setLightOpen(false)} />}
        </div>
      )}

      {photoOpen && <PhotoDialog trace={viewMode==='3d' && !window.matchMedia('(any-pointer: coarse)').matches && !isStandaloneHeadset(navigator.userAgent) ? trace : undefined} capture={capture} onClose={closePhoto} />}

      {/* In "3D" alone the plan with its floor bar is hidden: offer the floors here (Phase 8) */}
      {!walk.active && !vrActive && viewMode === '3d' && <FloorBar readOnly />}

      {walk.active && lightOpen && (walk.touch || !walk.locked) && (
        <div className="walk-settings">
          <LightSettingsCard activeQuality={activeQuality} onClose={() => setLightOpen(false)} withMode={viewMode !== '3d'} />
        </div>
      )}

      {!walk.active && !vrActive && (
        <div className="viewer3d-overlay">
          <button
            className="icon-button floating"
            onClick={() => viewerRef.current?.resetCamera()}
            title="Kamera auf das ganze Haus ausrichten"
            aria-label="Ansicht zurücksetzen"
          >
            <Icon name="camera" />
          </button>
          {viewMode === 'split' ? (
            <button className="primary walk-button" data-tour="walk" onClick={() => services.editor.showView('3d')}>
              <Icon name="walk" /> Besichtigen
            </button>
          ) : <button
            className="primary walk-button"
            data-tour="walk"
            onClick={(e) => startWalk((e.nativeEvent as PointerEvent).pointerType ?? 'mouse')}
            title="In der Ich-Perspektive durch das Haus laufen"
          >
            <Icon name="walk" />
            Begehen
          </button>}
          {viewMode === '3d' && vrSupported && (
            <button
              className="primary walk-button vr-button"
              onClick={startVR}
              disabled={vrStarting}
              title="Mit der VR-Brille (z. B. Meta Quest) durch das Haus gehen"
            >
              <Icon name="vr" />
              VR
            </button>
          )}
          <span className="hint mouse-only">Ziehen: drehen · Rechts ziehen: verschieben · Mausrad: zoomen</span>
          <span className="hint touch-only">1 Finger: drehen · 2 Finger: zoomen</span>
        </div>
      )}

      {walk.active && !walk.touch && !walk.locked && (
        <div className="walk-card" role="dialog" aria-label="Begehung">
          <strong>Ich-Perspektive</strong>
          <p>Klicke in die Ansicht, um loszulaufen.</p>
          <ul className="keys">
            <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> laufen</li>
            <li><kbd>Maus</kbd> oder <kbd>←</kbd><kbd>→</kbd> / <kbd>Q</kbd><kbd>E</kbd> umsehen</li>
            <li><kbd>Shift</kbd> rennen</li>
            <li><kbd>Leertaste</kbd> springen</li>
            <li><kbd>F</kbd> oder <kbd>Klick</kbd> Tür öffnen/schließen</li>
            <li><kbd>Esc</kbd> beenden</li>
          </ul>
          <div className="walk-card-actions">
            <button onClick={() => viewerRef.current?.stopWalk()}>Beenden</button>
            <button onClick={() => setPhotoOpen(true)} title="Foto von hier aus">
              <Icon name="photo" />
              Foto
            </button>
            <button onClick={() => setLightOpen((open) => !open)} title="Einstellungen: Tageszeit, Lampen, Detailgrad" aria-label="Einstellungen der 3D-Ansicht" aria-expanded={lightOpen}>
              <Icon name="gear" />
            </button>
            <button className="primary" onClick={() => viewerRef.current?.lockPointer()}>
              Loslaufen
            </button>
          </div>
        </div>
      )}

      {walk.active && !walk.touch && walk.locked && (
        <>
          <div className="crosshair" aria-hidden="true" />
          {walk.door ? (
            <div className="walk-door-hint" role="status">
              <kbd>F</kbd> {walk.door === 'open' ? 'Tür schließen' : 'Tür öffnen'}
            </div>
          ) : walk.table ? (
            <div className="walk-door-hint" role="status">
              <kbd>F</kbd> {walk.table === 'folded' ? 'Tisch aufklappen' : 'Tisch zuklappen'}
            </div>
          ) : walk.seat ? (
            <div className="walk-door-hint" role="status">
              <kbd>F</kbd> {walk.seat === 'sitting' ? 'Aufstehen (oder einfach loslaufen)' : 'Hinsetzen'}
            </div>
          ) : null}
          <div className="walk-legend">WASD laufen · ← → oder Q E drehen · Shift rennen · Leertaste springen · F Tür, Klapptisch oder Hinsetzen · Esc beenden</div>
        </>
      )}

      {walk.active && walk.touch && (
        <>
          <div className="walk-legend top">Wischen zum Umsehen · Joystick zum Laufen</div>
          <button className="icon-button floating walk-exit" onClick={() => viewerRef.current?.stopWalk()} aria-label="Begehung beenden" title="Begehung beenden">
            <Icon name="exit" />
          </button>
          <button className="icon-button floating walk-photo" onClick={() => setPhotoOpen(true)} aria-label="Foto" title="Foto von hier aus">
            <Icon name="photo" />
          </button>
          <button
            className={`icon-button floating walk-gear${lightOpen ? ' on' : ''}`}
            onClick={() => setLightOpen((open) => !open)}
            aria-label="Einstellungen der 3D-Ansicht"
            aria-expanded={lightOpen}
            title="Einstellungen: Tageszeit, Lampen, Detailgrad"
          >
            <Icon name="gear" />
          </button>
          <Joystick onChange={(x, y) => viewerRef.current?.setJoystick(x, y)} />
          {walk.door && (
            <button
              className="walk-door"
              onPointerDown={(event) => {
                // Pointer events instead of click, like the jump button (the other thumb may be on the joystick)
                event.preventDefault();
                viewerRef.current?.toggleDoor();
              }}
              onKeyDown={(event) => event.key === 'Enter' && viewerRef.current?.toggleDoor()}
              title={walk.door === 'open' ? 'Tür schließen' : 'Tür öffnen'}
            >
              <Icon name="door" size={22} />
              {walk.door === 'open' ? 'Schließen' : 'Öffnen'}
            </button>
          )}
          {!walk.door && walk.table && (
            <button
              className="walk-door"
              onPointerDown={(event) => {
                event.preventDefault();
                viewerRef.current?.toggleTable();
              }}
              onKeyDown={(event) => event.key === 'Enter' && viewerRef.current?.toggleTable()}
              title={walk.table === 'folded' ? 'Tisch aufklappen' : 'Tisch zuklappen'}
            >
              <Icon name="fold" size={22} />
              {walk.table === 'folded' ? 'Aufklappen' : 'Zuklappen'}
            </button>
          )}
          {!walk.door && !walk.table && walk.seat && (
            <button
              className="walk-door"
              onPointerDown={(event) => {
                event.preventDefault();
                viewerRef.current?.toggleSeat();
              }}
              onKeyDown={(event) => event.key === 'Enter' && viewerRef.current?.toggleSeat()}
              title={walk.seat === 'sitting' ? 'Aufstehen' : 'Hinsetzen'}
            >
              <Icon name="sofa" size={22} />
              {walk.seat === 'sitting' ? 'Aufstehen' : 'Hinsetzen'}
            </button>
          )}
          {/* Pointer events instead of click: iOS drops clicks while the other thumb is on the joystick */}
          <button
            className="walk-jump"
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              viewerRef.current?.setJump(true);
            }}
            onPointerUp={() => viewerRef.current?.setJump(false)}
            onPointerCancel={() => viewerRef.current?.setJump(false)}
            onKeyDown={(event) => event.key === 'Enter' && viewerRef.current?.setJump(true)}
            onKeyUp={() => viewerRef.current?.setJump(false)}
            aria-label="Springen"
            title="Springen"
          >
            <Icon name="jump" size={26} />
          </button>
        </>
      )}
    </div>
  );
}
