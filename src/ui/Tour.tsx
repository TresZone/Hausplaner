import { useEffect, useRef, useState } from 'react';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { COMPACT_QUERY } from './preferences';
import type { EditorServices } from '../editor2d/actions';
import {
  type Rect,
  type TourSession,
  SELECTED_ROOM_TARGET,
  applyTourStep,
  highlightFrame,
  type Insets,
  NO_INSETS,
  placeTourCardSafe,
  selectedRoomRect,
  stepText,
  visiblePart,
} from './tourSteps';
import { useMediaQuery } from './useMediaQuery';


interface Layout {
  readonly spot: Rect | null;
  readonly card: { left: number; top: number; maxHeight: number } | null;
}

const toRect = (box: DOMRect): Rect => ({ left: box.left, top: box.top, width: box.width, height: box.height });

/** First target that is visible on screen, as a rectangle: an element marked with the name, or the selected room. */
function findTarget(names: readonly string[], viewport: { width: number; height: number }, services: EditorServices): Rect | null {
  for (const name of names) {
    if (name === SELECTED_ROOM_TARGET) {
      const canvas = document.querySelector('.editor2d canvas');
      const room = canvas ? selectedRoomRect(services, toRect(canvas.getBoundingClientRect())) : null;
      const visible = room && visiblePart(room, viewport);
      if (visible) return visible;
      continue;
    }
    for (const element of document.querySelectorAll(`[data-tour~="${name}"]`)) {
      if (getComputedStyle(element).visibility === 'hidden') continue;
      const box = element.getBoundingClientRect();
      const visible = visiblePart(toRect(box), viewport);
      if (visible) return visible;
    }
  }
  return null;
}

/** Safe-area insets in px, read from an invisible element padded with env(safe-area-inset-*). */
function safeAreaInsets(probe: HTMLElement | null): Insets {
  if (!probe) return NO_INSETS;
  const style = getComputedStyle(probe);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return { top: px(style.paddingTop), right: px(style.paddingRight), bottom: px(style.paddingBottom), left: px(style.paddingLeft) };
}

/**
 * The target together with the collapsed panel sheet right above it (phones): a target at the bottom of the
 * screen, like the bar with the areas, gets the card above the sheet instead of over it.
 */
export function withSheetAbove(target: Rect, sheet: Rect | null): Rect {
  if (!sheet || sheet.height === 0) return target;
  const bottom = target.top + target.height;
  // Only when the target lies below the sheet's visible top (the sheet's box reaches behind the bar at the bottom)
  if (target.top <= sheet.top + 8) return target;
  const top = Math.min(target.top, sheet.top);
  return { left: target.left, top, width: target.width, height: bottom - top };
}

const sameLayout = (a: Layout, b: Layout) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The guided tour: a card with the explanation and a spotlight on the part of the app it talks about.
 * The app stays usable underneath, so every step can be tried out right away.
 */
export interface TourResult {
  /** Replace the sample house the tour opened by an empty plan. */
  readonly emptyPlan: boolean;
  /** Index of the last step the user saw. */
  readonly reachedStep: number;
}

export function Tour({ session, onClose }: { session: TourSession; onClose: (result: TourResult) => void }) {
  const services = useServices();
  const compact = useMediaQuery(COMPACT_QUERY);
  const touch = useMediaQuery('(pointer: coarse)');
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<Layout>({ spot: null, card: null });
  const cardRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const steps = session.steps;
  const step = steps[index]!;
  const last = index === steps.length - 1;

  // Show what the step talks about (tool, view, a selected room)
  useEffect(() => applyTourStep(services, step, compact), [services, step, compact]);

  useEffect(() => nextRef.current?.focus({ preventScroll: true }), [index]);

  // Follow the highlighted element every frame: views open, panels slide and the phone may be rotated
  useEffect(() => {
    let frame = 0;
    let current: Layout = { spot: null, card: null };
    const update = () => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const insets = safeAreaInsets(probeRef.current);
      const target = step.targets ? findTarget(step.targets, viewport, services) : null;
      // A target that lies (almost) entirely in the safe-area margin still gets a frame inside the screen
      const padded = target ? (highlightFrame(target, viewport, insets) ?? highlightFrame(target, viewport) ?? target) : null;
      const card = cardRef.current;
      const text = textRef.current;
      // Natural height: as if the text did not have to scroll
      const extra = text ? text.scrollHeight - text.clientHeight : 0;
      const size = card ? { width: card.offsetWidth, height: card.offsetHeight + extra } : { width: 0, height: 0 };
      // On phones the card keeps clear of the panel's handle too (it sits between a bar at the bottom and the
      // card), so no cut-off line of the panel shows under the card
      const anchor = compact && padded ? withSheetAbove(padded, document.querySelector('.sheet:not(.expanded)')?.getBoundingClientRect() ?? null) : padded;
      const placed = placeTourCardSafe(anchor, size, viewport, insets);
      const sameRect = (a: Rect | null, b: Rect | null) =>
        !!a && !!b && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;
      // The highlight stays on the target itself, the sheet only moves the card
      const placement = anchor !== padded && sameRect(placed.spot, anchor) ? { ...placed, spot: padded } : placed;
      const round = (rect: Rect | null) =>
        rect && { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
      const next: Layout = {
        spot: round(placement.spot),
        card: { left: Math.round(placement.left), top: Math.round(placement.top), maxHeight: Math.floor(placement.maxHeight) },
      };
      if (!sameLayout(next, current)) {
        current = next;
        setLayout(next);
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [step, services, compact]);

  const context = { touch, compact };
  const progress = ((index + 1) / steps.length) * 100;

  return (
    <div className="tour">
      <div ref={probeRef} className="tour-safe-area-probe" aria-hidden="true" />
      {layout.spot ? (
        <div
          className="tour-spot"
          style={{ left: layout.spot.left, top: layout.spot.top, width: layout.spot.width, height: layout.spot.height }}
        />
      ) : (
        <div className="tour-dim" />
      )}
      <div
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        style={
          layout.card
            ? { left: layout.card.left, top: layout.card.top, maxHeight: layout.card.maxHeight }
            : { visibility: 'hidden' }
        }
      >
        <div className="tour-progress" aria-hidden="true">
          <span style={{ width: `${progress}%` }} />
        </div>
        {/* Keyed by step: title and text slide in at each step (styles.css, "motion") */}
        <div key={`head-${index}`} className="tour-head">
          <span className="tour-icon" aria-hidden="true">
            <Icon name={step.icon} size={20} />
          </span>
          <div className="tour-heading">
            <span className="tour-count">
              Schritt {index + 1} von {steps.length}
            </span>
            <h2 id="tour-title">{step.title}</h2>
          </div>
          <button className="icon-button" onClick={() => onClose({ emptyPlan: false, reachedStep: index })} aria-label="Tour beenden" title="Tour beenden">
            <Icon name="close" size={20} />
          </button>
        </div>
        <p key={`text-${index}`} id="tour-text" className="tour-text" ref={textRef}>
          {stepText(step, context)}
        </p>
        <div className="tour-actions">
          {index > 0 && !last && (
            <button onClick={() => setIndex(index - 1)}>
              <Icon name="chevronLeft" size={18} />
              Zurück
            </button>
          )}
          {last ? (
            session.loadedSample ? (
              <>
                <button onClick={() => onClose({ emptyPlan: false, reachedStep: index })}>Beispielhaus behalten</button>
                <button ref={nextRef} className="primary" onClick={() => onClose({ emptyPlan: true, reachedStep: index })}>
                  <Icon name="newFile" size={18} />
                  Mit leerem Plan loslegen
                </button>
              </>
            ) : (
              <button ref={nextRef} className="primary" onClick={() => onClose({ emptyPlan: false, reachedStep: index })}>
                <Icon name="check" size={18} />
                Los geht's
              </button>
            )
          ) : (
            <button ref={nextRef} className="primary" onClick={() => setIndex(index + 1)}>
              {index === 0 ? 'Tour starten' : 'Weiter'}
              <Icon name="chevronRight" size={18} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
