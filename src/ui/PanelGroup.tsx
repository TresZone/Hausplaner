import { type ReactNode, useContext, useEffect, useId, useRef, useState } from 'react';
import type { EditorStore } from '../editor2d/editorState';
import { useStore } from '../utils/store';
import { AppContext } from './AppContext';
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
  const services = useContext(AppContext);
  const ref = useRef<HTMLElement>(null);
  // A button elsewhere asked for this group ("Dach", the area "Grundstück"): open it and bring it into view
  const reveal = () => {
    setOpen(true);
    savePanelGroupOpen(id, true);
    requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const toggle = () => {
    setOpen(!open);
    savePanelGroupOpen(id, !open);
  };
  return (
    <section ref={ref} className={`panel-group${open ? ' open' : ''}`} data-group={id} {...(tour ? { 'data-tour': tour } : {})}>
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
      {services && <FocusWatch editor={services.editor} id={id} onFocus={reveal} />}
      {open && (
        <div className="panel-group-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}

/** Opens its group when the editor asks for it (`panelFocus`), then clears the request. */
function FocusWatch({ editor, id, onFocus }: { editor: EditorStore; id: string; onFocus: () => void }) {
  const focused = useStore(editor, (s) => s.panelFocus === id);
  const latest = useRef(onFocus);
  latest.current = onFocus;
  useEffect(() => {
    if (!focused) return;
    latest.current();
    editor.set({ panelFocus: null });
  }, [focused, editor]);
  return null;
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
