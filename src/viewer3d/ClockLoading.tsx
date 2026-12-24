import { useEffect, useRef, useState } from 'react';
import type { LightTurn } from './lightTurn';
import './clockLoading.css';

const TITLES: Record<LightTurn, string> = {
  day: 'Es wird an der Uhr gedreht',
  night: 'Es wird an der Uhr gedreht',
  lampsOn: 'Die Lampen gehen an',
  lampsOff: 'Die Lampen gehen aus',
};
const HINTS: Record<LightTurn, string> = {
  day: 'Es wird Tag',
  night: 'Es wird Nacht',
  lampsOn: 'Licht und Schatten entstehen',
  lampsOff: 'Licht und Schatten entstehen',
};
/** Quicker than this and nothing is shown at all (see the delay in clockLoading.css). */
const UNSEEN_MS = 140;
/** Once visible, the sky gets the time to turn. */
const TURN_MS = 1350;
const EXIT_MS = 320;

/** How long the turning sky stays after the picture is ready, `elapsed` ms after it started. */
export function clockRest(elapsed: number, still: boolean): number {
  return elapsed < UNSEEN_MS || still ? 0 : Math.max(0, TURN_MS - elapsed);
}

interface ClockLoadingProps {
  readonly turn: LightTurn;
  readonly percent: number;
  readonly onClosed: () => void;
}

/**
 * Covers the view while the light of the house changes. Everything that moves is a transform or an opacity, so
 * it keeps moving while the page is busy with the shadows. The settings card stays in front: the slider that
 * started this may still be held.
 */
export function ClockLoading({ turn, percent, onClosed }: ClockLoadingProps) {
  const [leaving, setLeaving] = useState(false);
  const since = useRef(0);
  const ready = percent === 100;
  useEffect(() => {
    since.current = performance.now();
  }, []);
  useEffect(() => {
    if (!ready) {
      setLeaving(false);
      return;
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const elapsed = performance.now() - since.current;
    if (still || elapsed < UNSEEN_MS) {
      onClosed();
      return;
    }
    let timer = window.setTimeout(() => {
      setLeaving(true);
      timer = window.setTimeout(onClosed, EXIT_MS);
    }, clockRest(elapsed, still));
    return () => window.clearTimeout(timer);
  }, [ready, onClosed]);

  return (
    <div className={`clock-turn to-${turn}${leaving ? ' is-leaving' : ''}`}>
      <div className="clock-scene" aria-hidden="true">
        <div className="clock-sky clock-day" />
        <div className="clock-sky clock-night">
          <i className="clock-stars" />
        </div>
        <div className="clock-wheel">
          <i className="clock-sun" />
          <i className="clock-moon" />
        </div>
        <div className="clock-ground" />
        <svg className="clock-house" viewBox="0 0 400 130" preserveAspectRatio="xMidYMax meet">
          <path fill="#142030" d="M-900 116Q-400 96 0 112t200 0 200 2 900-4v30H-900zM138 120V62l-10 4 52-36 25 17V35h11v19l56 14-9 3v49z" />
          <path fill="#142030" d="M84 114c-24-12-20-52-9-64 14 10 24 60 9 64zM322 114c-17-12-15-40-6-49 11 8 18 46 6 49z" />
          <path className="clock-windows" fill="#ffc879" d="M156 74h18v16h-18zM184 74h18v16h-18zM216 78h36v20h-36z" />
        </svg>
      </div>
      <div className="clock-copy" role="status">
        <span className="clock-face" aria-hidden="true">
          <i className="clock-minutes" />
          <i className="clock-hours" />
        </span>
        <strong>{TITLES[turn]}</strong>
        <span>{HINTS[turn]}</span>
        <div className="clock-bar" role="progressbar" aria-label={TITLES[turn]} aria-valuenow={percent}>
          <i style={{ transform: `scaleX(${percent / 100})` }} />
        </div>
      </div>
    </div>
  );
}
