import { useEffect, useState } from 'react';
import { Icon, type IconName } from './icons';

/**
 * Welcome screen on the very first start: a short greeting and three ways to begin – the guided tour,
 * an empty plan or a saved file. Shown once; the tour can be started again from the settings.
 */
export function WelcomeDialog({
  onTutorial,
  onNew,
  onOpen,
  onDismiss,
}: {
  onTutorial: () => void;
  onNew: () => void;
  /** Opens the file dialog; resolves true once a plan was loaded (false: cancelled or failed). */
  onOpen: () => Promise<boolean>;
  /** Esc: just close (the plan stays empty). */
  onDismiss: () => void;
}) {
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  const open = async () => {
    setOpening(true);
    try {
      await onOpen();
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="dialog-backdrop welcome-backdrop">
      <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-text">
        <div className="welcome-hero">
          <span className="welcome-logo" aria-hidden="true">
            <Icon name="sample" size={40} />
          </span>
          <h1 id="welcome-title">Willkommen beim Hausplaner</h1>
          <p id="welcome-text">
            Zeichne deinen Grundriss, richte die Räume ein und lauf in 3D durch dein Haus – am PC, Tablet und Handy.
          </p>
          <ul className="welcome-features" aria-label="Das kannst du hier tun">
            <Feature icon="wall" label="Grundriss zeichnen" />
            <Feature icon="sofa" label="Einrichten" />
            <Feature icon="walk" label="In 3D begehen" />
          </ul>
        </div>

        <div className="welcome-choices">
          <Choice
            primary
            icon="sparkle"
            title="Tutorial starten"
            text="Eine kurze Tour zeigt dir Schritt für Schritt alles Wichtige (ca. 5 Minuten)."
            onClick={onTutorial}
            autoFocus
          />
          <Choice icon="pencil" title="Neue Zeichnung" text="Gleich loslegen mit einem leeren Plan." onClick={onNew} />
          <Choice
            icon="open"
            title={opening ? 'Datei wird geöffnet …' : 'Datei laden'}
            text="Einen gespeicherten Plan (.hausplan.json) öffnen."
            onClick={() => void open()}
          />
        </div>

        <p className="welcome-note">
          Deine Pläne bleiben auf deinem Gerät. Die Tour findest du jederzeit unter Menü › Einstellungen.
        </p>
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
  title,
  text,
  onClick,
  primary = false,
  autoFocus = false,
}: {
  icon: IconName;
  title: string;
  text: string;
  onClick: () => void;
  primary?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <button className={`welcome-choice${primary ? ' primary' : ''}`} onClick={onClick} autoFocus={autoFocus}>
      <span className="welcome-choice-icon" aria-hidden="true">
        <Icon name={icon} size={24} />
      </span>
      <span className="welcome-choice-text">
        <strong>{title}</strong>
        <span>{text}</span>
      </span>
      <Icon name="chevronRight" size={20} />
    </button>
  );
}
