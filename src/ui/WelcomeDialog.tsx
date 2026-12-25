import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { DEFAULT_HOUSE_NAME } from '../editor2d/actions';
import { hasContent } from '../io/autosave';
import { roomAreaSquareMeters } from '../model/rooms';
import { floorsBottomUp } from '../model/stairs';
import type { Floor, Project, ProjectMode } from '../model/types';
import { formatSquareMeters } from '../utils/format';
import { Icon, type IconName } from './icons';
import { SketchBackdrop } from './SketchBackdrop';
import { SketchWordmark } from './SketchWordmark';
import { MODE_TEXTS } from './OnlineInfo';
import { usePageTurn } from './pageTurn';
import { autoFocusText } from './textFocus';

/** Short description of a plan for the welcome screen, e.g. "2 Geschosse · 5 Räume · 71,09 m²". */
export function planSummary(project: Project): string {
  const floors = project.floors.length;
  const rooms = project.floors.flatMap((floor) => floor.rooms);
  const area = rooms.reduce((sum, room) => sum + roomAreaSquareMeters(room), 0);
  return [
    `${floors} ${floors === 1 ? 'Geschoss' : 'Geschosse'}`,
    rooms.length > 0 ? `${rooms.length} ${rooms.length === 1 ? 'Raum' : 'Räume'}` : null,
    area > 0 ? formatSquareMeters(area) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Welcome screen at every start (setting "Wenn die App startet: Startbildschirm").
 * First time (no plan yet): the tutorial on top. Later: "Weitermachen mit <house>" on top, the tutorial as a link.
 * Below: a new drawing (asks for the house's name) and loading a file.
 */
export function WelcomeDialog({
  project: currentProject,
  leaving = false,
  onContinue,
  onTutorial,
  onNew,
  onOpen,
  onDismiss,
  update,
}: {
  /** The plan that is open behind the welcome screen (the last one, restored). */
  project: Project;
  /** Turning like a page after a choice: taps and keys are ignored, the content stays as it was. */
  leaving?: boolean;
  onContinue: () => void;
  onTutorial: () => void;
  /** Starts an empty plan with this name, offline (as always) or online (with the plot search). */
  onNew: (name: string, mode: ProjectMode) => void;
  /** Opens the file dialog; resolves true once a plan was loaded (false: cancelled or failed). */
  onOpen: () => Promise<boolean>;
  /** Esc on the first start: just close (the plan stays empty). */
  onDismiss: () => void;
  /** Notice of a new version, shown at the bottom of the card (nothing when there is none). */
  update?: ReactNode;
}) {
  // The screen keeps showing the plan it opened with, also while it turns away after "Neue Zeichnung"
  const [project] = useState(currentProject);
  const resume = hasContent(project);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<ProjectMode>('offline');
  const [opening, setOpening] = useState(false);
  // Phones: no keyboard before the form is seen (it would cover the choices and buttons), see textFocus.ts
  const [focusName] = useState(() => autoFocusText());

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || leaving) return;
      if (naming) setNaming(false);
      else if (resume) onContinue();
      else onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [naming, resume, leaving, onContinue, onDismiss]);

  const page = useRef<HTMLDivElement>(null);
  usePageTurn(page, leaving);

  const open = async () => {
    setOpening(true);
    try {
      await onOpen();
    } finally {
      setOpening(false);
    }
  };

  const submitName = (event: FormEvent) => {
    event.preventDefault();
    onNew(name.trim() || DEFAULT_HOUSE_NAME, mode);
  };

  return (
    <div className={`dialog-backdrop welcome-backdrop${leaving ? ' leaving' : ''}`} inert={leaving}>
      {/* The two frames of the page turn (pageTurn.ts); no boxes of their own before */}
      <div className="page-ahead">
        <div className="page-still">
          <div
            ref={page}
            className={`welcome${resume ? ' resume' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="welcome-title"
            aria-describedby="welcome-text"
          >
            <SketchBackdrop />
            <div className="welcome-hero">
              <span className="welcome-logo" aria-hidden="true">
                <Icon name="sample" size={resume ? 40 : 52} />
              </span>
              <SketchWordmark />
              <h1 id="welcome-title">{resume ? 'Willkommen zurück' : 'Willkommen!'}</h1>
              <p id="welcome-text">
                {resume
                  ? 'Mach mit deinem Haus weiter, fang ein neues an oder öffne eine Datei.'
                  : 'Zeichne deinen Grundriss, richte die Räume ein und lauf in 3D durch dein Haus – am PC, Tablet und Handy.'}
              </p>
              {!resume && (
                <ul className="welcome-features" aria-label="Das kannst du hier tun">
                  <Feature icon="wall" label="Grundriss zeichnen" />
                  <Feature icon="sofa" label="Einrichten" />
                  <Feature icon="walk" label="In 3D begehen" />
                </ul>
              )}
            </div>

            {naming ? (
              <form className="welcome-name" onSubmit={submitName}>
                <label htmlFor="welcome-house-name">Wie soll dein Haus heißen?</label>
                <input
                  id="welcome-house-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={`z. B. ${DEFAULT_HOUSE_NAME}`}
                  maxLength={60}
                  autoFocus={focusName}
                  enterKeyHint="go"
                />
                <p>Den Namen kannst du später im Panel ändern, wenn nichts ausgewählt ist.</p>
                <fieldset className="welcome-mode">
                  <legend>Wie möchtest du planen?</legend>
                  {(['offline', 'online'] as const).map((option) => (
                    <label key={option} className={`welcome-mode-option${mode === option ? ' active' : ''}`}>
                      <input type="radio" name="welcome-mode" value={option} checked={mode === option} onChange={() => setMode(option)} />
                      <span className="welcome-mode-icon" aria-hidden="true">
                        <Icon name={option === 'online' ? 'globe' : 'shield'} size={22} />
                      </span>
                      <span className="welcome-mode-text">
                        <strong>{MODE_TEXTS[option].title}</strong>
                        <span>{MODE_TEXTS[option].text}</span>
                      </span>
                    </label>
                  ))}
                  {mode === 'online' && (
                    <p className="welcome-mode-note">
                      Gesendet wird nur, wonach du suchst: die Adresse an die Adresssuche von OpenStreetMap, Flurstücksangaben an das Land
                      Hessen. Danach führt dich die App Schritt für Schritt: Grundstück, Geländehöhen, Luftbild. Umstellen kannst du das später
                      im Menü.
                    </p>
                  )}
                </fieldset>
                <div className="welcome-name-actions">
                  <button type="button" onClick={() => setNaming(false)}>
                    <Icon name="chevronLeft" size={18} />
                    Zurück
                  </button>
                  <button type="submit" className="primary">
                    Los geht's
                    <Icon name="chevronRight" size={18} />
                  </button>
                </div>
              </form>
            ) : (
              <div className="welcome-choices">
                {resume ? (
                  <Choice
                    primary
                    preview={<PlanPreview project={project} />}
                    title={`Weitermachen mit „${project.name}“`}
                    text={planSummary(project)}
                    onClick={onContinue}
                    autoFocus
                  />
                ) : (
                  <Choice
                    primary
                    icon="sparkle"
                    title="Tutorial starten"
                    text="Eine kurze Tour zeigt dir Schritt für Schritt alles Wichtige (ca. 5 Minuten)."
                    onClick={onTutorial}
                    autoFocus
                  />
                )}
                <Choice
                  icon="pencil"
                  title="Neue Zeichnung"
                  text={
                    resume
                      ? 'Ein neues Haus mit leerem Plan – offline oder online mit Grundstückssuche. Der bisherige bleibt wiederherstellbar.'
                      : 'Leerer Plan – offline wie gewohnt oder online mit deinem echten Grundstück (Hessen).'
                  }
                  onClick={() => setNaming(true)}
                />
                <Choice
                  icon="open"
                  title={opening ? 'Datei wird geöffnet …' : 'Datei laden'}
                  text="Einen gespeicherten Plan (.hausplan.json) öffnen."
                  onClick={() => void open()}
                />
              </div>
            )}

            {resume && !naming && (
              <button className="welcome-tutorial-link" onClick={onTutorial}>
                <Icon name="sparkle" size={18} />
                Tutorial starten
              </button>
            )}
            {update}
          </div>
        </div>
      </div>
    </div>
  );
}

function Feature({ icon, label }: { icon: IconName; label: string }) {
  return (
    <li>
      <Icon name={icon} size={18} />
      {label}
    </li>
  );
}

function Choice({
  icon,
  preview,
  title,
  text,
  onClick,
  primary = false,
  autoFocus = false,
}: {
  icon?: IconName;
  preview?: ReactNode;
  title: string;
  text: string;
  onClick: () => void;
  primary?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <button className={`welcome-choice${primary ? ' primary' : ''}`} onClick={onClick} autoFocus={autoFocus}>
      <span className={`welcome-choice-icon${preview ? ' preview' : ''}`} aria-hidden="true">
        {preview ?? (icon && <Icon name={icon} size={24} />)}
      </span>
      <span className="welcome-choice-text">
        <strong>{title}</strong>
        <span>{text}</span>
      </span>
      <Icon name="chevronRight" size={20} />
    </button>
  );
}

/** Floor with the most walls (usually the ground floor) for the small preview. */
function previewFloor(project: Project): Floor | undefined {
  return floorsBottomUp(project).reduce<Floor | undefined>(
    (best, floor) => (!best || floor.walls.length > best.walls.length ? floor : best),
    undefined,
  );
}

/** Tiny drawing of the plan (walls and rooms) on the "Weitermachen" button. */
export function PlanPreview({ project }: { project: Project }) {
  const floor = previewFloor(project);
  const points = floor ? floor.walls.flatMap((wall) => [wall.start, wall.end]) : [];
  if (!floor || points.length === 0) return <Icon name="sample" size={24} />;
  const minX = Math.min(...points.map((p) => p.x));
  const maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxY = Math.max(...points.map((p) => p.y));
  const size = Math.max(maxX - minX, maxY - minY, 100);
  const pad = size * 0.08;
  const viewBox = `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`;
  return (
    <svg className="plan-preview" viewBox={viewBox} preserveAspectRatio="xMidYMid meet">
      {floor.rooms.map((room) => (
        <polygon key={room.id} points={room.polygon.map((p) => `${p.x},${p.y}`).join(' ')} className="plan-preview-room" />
      ))}
      {floor.walls.map((wall, index) => (
        <line
          key={wall.id}
          style={drawIn(Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), index, floor.walls.length)}
          x1={wall.start.x}
          y1={wall.start.y}
          x2={wall.end.x}
          y2={wall.end.y}
          strokeWidth={Math.max(wall.thickness, size * 0.025)}
          className="plan-preview-wall"
        />
      ))}
    </svg>
  );
}

/** The walls of the preview draw themselves one after another (CSS animation "plan-draw"). */
function drawIn(length: number, index: number, count: number): CSSProperties {
  return {
    strokeDasharray: length,
    ['--wall-length' as string]: length,
    animationDelay: `${0.25 + (0.45 * index) / Math.max(1, count)}s`,
  };
}
