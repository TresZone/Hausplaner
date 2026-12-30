import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

/**
 * The building blocks that keep the app short: every explanation sits behind the same small (i) next to the
 * thing it explains (`Info`), rarely used controls sit behind "Mehr" (`More`), and everything that is on or off
 * is the same switch (`SwitchRow`). New texts belong into `Info`, not under the controls.
 */

const BUBBLE_WIDTH = 300;
const EDGE = 12;

interface BubblePlace {
  readonly left: number;
  readonly width: number;
  readonly maxHeight: number;
  /** Below the button (`top`) or, near the lower edge, above it (`bottom`). */
  readonly top?: number;
  readonly bottom?: number;
}

/** Where the bubble goes: at the button, inside the window, on the side with more room. */
export function bubblePlace(anchor: { left: number; right: number; top: number; bottom: number }, width: number, height: number): BubblePlace {
  const bubble = Math.min(BUBBLE_WIDTH, width - 2 * EDGE);
  const middle = (anchor.left + anchor.right) / 2;
  const left = Math.min(Math.max(EDGE, middle - bubble / 2), width - bubble - EDGE);
  const below = height - anchor.bottom - EDGE;
  const above = anchor.top - EDGE;
  return below >= 220 || below >= above
    ? { left, width: bubble, top: anchor.bottom - 4, maxHeight: Math.max(120, below) }
    : { left, width: bubble, bottom: height - anchor.top - 4, maxHeight: Math.max(120, above) };
}

/** A small (i) that shows its explanation in a bubble; a tap anywhere or Esc closes it. */
export function Info({ label, children }: { /** What is explained, for screen readers and as title of the bubble. */ label: string; children: ReactNode }) {
  const [place, setPlace] = useState<BubblePlace | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const close = () => {
    setPlace(null);
    button.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!place) return;
    bubble.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Only the bubble closes, not the dialog below it
      event.stopImmediatePropagation();
      close();
    };
    const onResize = () => setPlace(null);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [place]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="info-button"
        aria-label={`Erklärung: ${label}`}
        aria-haspopup="dialog"
        aria-expanded={place !== null}
        title="Erklärung zeigen"
        onClick={() => {
          const rect = button.current?.getBoundingClientRect();
          if (rect) setPlace(bubblePlace(rect, window.innerWidth, window.innerHeight));
        }}
      >
        <Icon name="info" size={18} />
      </button>
      {place &&
        createPortal(
          <div className="info-layer" onClick={(event) => event.target === event.currentTarget && close()}>
            <div ref={bubble} className="info-bubble" role="dialog" aria-label={label} tabIndex={-1} style={place}>
              <strong>{label}</strong>
              <div>{children}</div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** A small heading with its explanation behind the (i). */
export function Heading({ title, info }: { title: string; info?: ReactNode }) {
  return (
    <div className="heading-row">
      <h3>{title}</h3>
      {info && <Info label={title}>{info}</Info>}
    </div>
  );
}

/** Rarely used controls, closed until asked for. `hint` names what is inside. */
export function More({ label = 'Mehr', hint, children }: { label?: string; hint?: string; children: ReactNode }) {
  return (
    <details className="more">
      <summary>
        <Icon name="chevronDown" size={18} />
        <span>{label}</span>
        {hint && <em>{hint}</em>}
      </summary>
      <div className="more-body">{children}</div>
    </details>
  );
}

/** One line: name (with explanation) on the left, control on the right. */
export function Row({ title, info, children }: { title: string; info?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <span className="setting-name">
        {title}
        {info && <Info label={title}>{info}</Info>}
      </span>
      {children}
    </div>
  );
}

/** The switch itself; `label` names it for screen readers. */
export function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className={`switch-button${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}>
      <span className="switch" aria-hidden="true" />
    </button>
  );
}

/** Something that is on or off. */
export function SwitchRow({ title, info, on, onChange }: { title: string; info?: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Row title={title} info={info}>
      <Switch label={title} on={on} onChange={onChange} />
    </Row>
  );
}

/** One of several, as a list that opens. */
export function SelectRow<T extends string>({
  title,
  info,
  value,
  options,
  onChange,
}: {
  title: string;
  info?: ReactNode;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <Row title={title} info={info}>
      <select aria-label={title} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Row>
  );
}
