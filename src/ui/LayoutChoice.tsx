import { useEffect, useRef, useState } from 'react';
import type { UiLayout } from '../editor2d/editorState';
import { Icon } from './icons';
import { COMPACT_QUERY } from './preferences';
import { useMediaQuery } from './useMediaQuery';
import { LAYOUTS } from './workAreas';

/**
 * "Wie möchtest du arbeiten?": the choice between the layouts "Klassisch" and "Arbeitsbereiche", each with a
 * small sketch of the screen. Asked once at the first start and at the beginning of the tutorial; the
 * settings can change it any time.
 */
export function LayoutChoice({
  current,
  purpose,
  onChoose,
  onCancel,
}: {
  current: UiLayout;
  /** "tour": the tutorial starts after the choice; "start": the first start of the app. */
  purpose: 'tour' | 'start';
  onChoose: (layout: UiLayout) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<UiLayout>(current);
  // Phones show the bars at the bottom: sketches and texts describe what the user will really see
  const phone = useMediaQuery(COMPACT_QUERY);
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => confirm.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="export-dialog layout-choice" role="dialog" aria-modal="true" aria-labelledby="layout-title">
        <div className="export-header">
          <h2 id="layout-title">
            <Icon name="sliders" size={20} /> Wie möchtest du arbeiten?
          </h2>
          <button className="icon-button" onClick={onCancel} aria-label="Schließen" title="Schließen (Esc)">
            <Icon name="close" />
          </button>
        </div>
        <div className="export-body">
          <p className="layout-intro">
            Der Hausplaner kann seine Werkzeuge auf zwei Arten zeigen. Beide können dasselbe, nur die Anordnung ist anders. Wechseln
            kannst du jederzeit unter Menü › Einstellungen › Ansicht.
          </p>
          <div className="layout-options" role="radiogroup" aria-label="Ansicht">
            {LAYOUTS.map((layout) => (
              <button
                key={layout.id}
                role="radio"
                aria-checked={selected === layout.id}
                className={`layout-option${selected === layout.id ? ' active' : ''}`}
                onClick={() => setSelected(layout.id)}
                onDoubleClick={() => onChoose(layout.id)}
              >
                <LayoutSketch layout={layout.id} phone={phone} />
                <strong>
                  {layout.name}
                  {selected === layout.id && <Icon name="check" size={18} />}
                </strong>
                <span>{phone ? layout.phoneText : layout.text}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="export-footer">
          <button ref={confirm} className="primary" onClick={() => onChoose(selected)}>
            {purpose === 'tour' ? 'Weiter zur Tour' : 'So arbeiten'}
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** A tiny drawing of the screen in this layout: bars, plan and panel as simple shapes; on phones a phone. */
export function LayoutSketch({ layout, phone = false }: { layout: UiLayout; phone?: boolean }) {
  if (phone) return <PhoneSketch layout={layout} />;
  const tools = layout === 'classic' ? 7 : 4;
  return (
    <svg className="layout-sketch" viewBox="0 0 160 100" aria-hidden="true">
      <rect x="1" y="1" width="158" height="98" rx="8" className="sk-frame" />
      {/* top bar */}
      <rect x="1" y="1" width="158" height="14" rx="8" className="sk-bar" />
      <rect x="6" y="5" width="8" height="6" rx="2" className="sk-accent" />
      {layout === 'areas' &&
        [0, 1, 2, 3].map((i) => <rect key={i} x={46 + i * 18} y="5" width="15" height="6" rx="2" className={i === 0 ? 'sk-accent' : 'sk-soft'} />)}
      {/* tool rail on the left */}
      <rect x="1" y="15" width="16" height="84" className="sk-bar" />
      {Array.from({ length: tools }, (_, i) => (
        <rect key={i} x="5" y={20 + i * 10.5} width="8" height="7" rx="2" className={i === 1 ? 'sk-accent' : 'sk-soft'} />
      ))}
      {/* plan */}
      <rect x="22" y="22" width="80" height="56" rx="2" className="sk-plan" />
      <path d="M30 30 H94 V70 H30 Z M62 30 V70 M30 50 H62" className="sk-wall" />
      {/* panel on the right */}
      <rect x="120" y="15" width="39" height="84" className="sk-bar" />
      {Array.from({ length: layout === 'classic' ? 7 : 3 }, (_, i) => (
        <rect key={i} x="125" y={21 + i * 10} width={i === 0 ? 22 : 29} height="5" rx="2" className="sk-soft" />
      ))}
    </svg>
  );
}

/** The phone screen: top bar, (tool strip of the area), plan, the panel's handle and the bar at the bottom. */
function PhoneSketch({ layout }: { layout: UiLayout }) {
  const x = 56;
  const width = 48;
  const strip = layout === 'areas';
  const planTop = strip ? 22 : 14;
  return (
    <svg className="layout-sketch" viewBox="0 0 160 100" aria-hidden="true">
      <rect x={x} y="1" width={width} height="98" rx="7" className="sk-frame" />
      {/* top bar */}
      <rect x={x + 4} y="5" width="6" height="5" rx="1.5" className="sk-accent" />
      <rect x={x + 14} y="5" width="16" height="5" rx="1.5" className="sk-soft" />
      {/* tools of the area at the top */}
      {strip && [0, 1, 2, 3, 4].map((i) => <rect key={i} x={x + 4 + i * 8.4} y="14" width="6" height="5" rx="1.5" className={i === 0 ? 'sk-accent' : 'sk-soft'} />)}
      {/* plan */}
      <rect x={x + 3} y={planTop} width={width - 6} height={70 - planTop} rx="2" className="sk-plan" />
      <path d={`M${x + 9} ${planTop + 8} H${x + 39} V${planTop + 34} H${x + 9} Z M${x + 24} ${planTop + 8} V${planTop + 34}`} className="sk-wall" />
      {/* panel handle, pulled up from below */}
      <rect x={x + 1} y="74" width={width - 2} height="9" className="sk-bar" />
      <rect x={x + 19} y="76" width="10" height="2" rx="1" className="sk-soft" />
      {/* bar at the bottom: classic tools or the four areas */}
      <rect x={x + 1} y="84" width={width - 2} height="14" rx="6" className="sk-bar" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={x + 5 + i * 10.5} y="88" width="7" height="6" rx="1.5" className={i === 0 ? 'sk-accent' : 'sk-soft'} />
      ))}
    </svg>
  );
}
