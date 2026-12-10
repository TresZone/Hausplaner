import { type ReactNode, useId, useState } from 'react';
import { Icon, type IconName } from './icons';
import { panelGroupOpen, savePanelGroupOpen } from './preferences';

/**
 * A group of the panel that opens and closes ("Geschoss", "Dach", "Grundstück" …). Closed it shows a one-line
 * summary, so the panel stays short; the browser remembers which groups are open.
 */
export function PanelGroup({
  id,
  icon,
  title,
  summary,
  defaultOpen = false,
  tour,
  children,
}: {
  /** Key under which the open state is remembered. */
  id: string;
  icon: IconName;
  title: string;
  /** One line about the content, shown under the title. */
  summary?: string;
  defaultOpen?: boolean;
  /** Target of the guided tour (data-tour). */
  tour?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => panelGroupOpen(id, defaultOpen));
  const bodyId = useId();
  const toggle = () => {
    setOpen(!open);
    savePanelGroupOpen(id, !open);
  };
  return (
    <section className={`panel-group${open ? ' open' : ''}`} data-group={id} {...(tour ? { 'data-tour': tour } : {})}>
      <button className="panel-group-header" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
        <span className="panel-group-icon">
          <Icon name={icon} size={18} />
        </span>
        <span className="panel-group-text">
          <strong>{title}</strong>
          {summary && <span>{summary}</span>}
        </span>
        <Icon name="chevronDown" size={18} />
      </button>
      {open && (
        <div className="panel-group-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}

/** A short hint behind an (i) button, instead of a paragraph that is always there. */
export function InfoNote({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`info-note${open ? ' open' : ''}`}>
      <button className="info-note-button" aria-expanded={open} onClick={() => setOpen(!open)} title={open ? 'Erklärung ausblenden' : 'Erklärung zeigen'}>
        <Icon name="info" size={18} />
        <span>{label}</span>
      </button>
      {open && <p className="note">{children}</p>}
    </div>
  );
}
