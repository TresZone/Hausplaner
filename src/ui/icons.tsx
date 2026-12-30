/** One consistent icon set (24 × 24, 1.8 px rounded strokes), drawn for this app – no external assets. */
const PATHS = {
  select: 'M6 3.5l12.5 7-5.6 1.7-2.4 5.6z',
  wall: 'M3 8.5h18v7H3z M7.5 8.5l-3 7 M12.5 8.5l-3 7 M17.5 8.5l-3 7',
  door: 'M4 21h16 M6.5 21V3.5h11V21 M14.5 12.5h.01',
  window: 'M4.5 4.5h15v15h-15z M12 4.5v15 M4.5 12h15',
  undo: 'M9 14.5L4 9.5l5-5 M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'M15 14.5l5-5-5-5 M20 9.5H9.5a5.5 5.5 0 0 0 0 11H13',
  zoomIn: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M20 20l-4.8-4.8 M10.5 7.5v6 M7.5 10.5h6',
  zoomOut: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M20 20l-4.8-4.8 M7.5 10.5h6',
  fullscreen: 'M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9 M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9 M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15 M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15',
  fullscreenExit: 'M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4 M20 9h-3.5A1.5 1.5 0 0 1 15 7.5V4 M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20 M4 15h3.5A1.5 1.5 0 0 1 9 16.5V20',
  fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  newFile: 'M14 3H6.5v18h11V6.5z M14 3v3.5h3.5 M12 10.5v6 M9 13.5h6',
  open: 'M3.5 6.5h6l2 2h9v10.5h-17z',
  save: 'M5 3.5h11l3 3V20.5H5z M8 3.5v5h7v-5 M8 20.5v-6.5h8v6.5',
  sample: 'M3.5 11L12 4l8.5 7 M5.5 9.5v10.5h13V9.5 M10 20v-5.5h4V20',
  magnet: 'M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z M6 8h4 M14 8h4',
  ruler: 'M3.5 16.5L16.5 3.5l4 4-13 13z M7.5 12.5l2 2 M10.5 9.5l2 2 M13.5 6.5l2 2',
  grid: 'M4.5 4.5h15v15h-15z M4.5 9.5h15 M4.5 14.5h15 M9.5 4.5v15 M14.5 4.5v15',
  angle: 'M4 20h16 M4 20L15 6 M9.5 20a6 6 0 0 0-1.6-4.2',
  gear: 'M9.90 5.53L10.07 2.90A9.3 9.3 0 0 1 13.93 2.90L14.10 5.53A6.8 6.8 0 0 1 16.55 6.95L18.91 5.78A9.3 9.3 0 0 1 20.84 9.13L18.65 10.59A6.8 6.8 0 0 1 18.65 13.41L20.84 14.87A9.3 9.3 0 0 1 18.91 18.22L16.55 17.05A6.8 6.8 0 0 1 14.10 18.47L13.93 21.10A9.3 9.3 0 0 1 10.07 21.10L9.90 18.47A6.8 6.8 0 0 1 7.45 17.05L5.09 18.22A9.3 9.3 0 0 1 3.16 14.87L5.35 13.41A6.8 6.8 0 0 1 5.35 10.59L3.16 9.13A9.3 9.3 0 0 1 5.09 5.78L7.45 6.95A6.8 6.8 0 0 1 9.90 5.53Z M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z',
  export: 'M12 14.5V3.5 M7.5 8L12 3.5 16.5 8 M5 11.5v9h14v-9',
  pdf: 'M14 3H6.5v18h11V6.5z M14 3v3.5h3.5 M9 12.5h6 M9 15.5h6 M9 18.5h3.5',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9',
  image: 'M4 5h16v14H4z M4 16l4.5-4.5 4 4 2.5-2.5L20 18 M15.5 8.5h.01',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2.5v2 M12 19.5v2 M5.3 5.3l1.4 1.4 M17.3 17.3l1.4 1.4 M2.5 12h2 M19.5 12h2 M5.3 18.7l1.4-1.4 M17.3 6.7l1.4-1.4',
  calendar: 'M4.5 6h15v14h-15z M4.5 10h15 M8.5 3.5v4 M15.5 3.5v4 M8.5 14h.01 M12 14h.01 M15.5 14h.01 M8.5 17h.01 M12 17h.01',
  moon: 'M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  trash: 'M4.5 7h15 M9.5 7V4.5h5V7 M6.5 7l1 13.5h9l1-13.5 M10.5 11v6 M13.5 11v6',
  close: 'M6.5 6.5l11 11 M17.5 6.5l-11 11',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M9.6 9.3a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.2.9-1.2 1.8v.4 M12 16.8h.01',
  swapSide: 'M7 3.5L3.5 7 7 10.5 M3.5 7h13 M17 13.5l3.5 3.5-3.5 3.5 M20.5 17h-13',
  hinge: 'M5 4v16 M5 8h3 M5 16h3 M19 20A14 14 0 0 0 5 6',
  mirror: 'M12 3v18 M9.5 6.5L4 17.5h5.5z M14.5 6.5l5.5 11h-5.5z',
  fold: 'M4.5 3.5v17 M4.5 10h15 M17 10v10 M8 6.5a5 5 0 0 1 7 1.5 M15 5v3h-3',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M15.5 8.5l-2.2 4.8-4.8 2.2 2.2-4.8z',
  camera: 'M4 12a8 8 0 1 0 2.4-5.7 M4 4.5v4.5h4.5',
  menu: 'M4 7h16 M4 12h16 M4 17h16',
  chat: 'M4.5 5h15v10.5H10l-5.5 4.5z M8.5 9.5h7 M8.5 12h4',
  paste: 'M9 3.5h6v3H9z M9 5H5.5v15.5h13V5H15 M9 12h6 M9 15.5h6',
  chevronUp: 'M6 14.5l6-6 6 6',
  chevronDown: 'M6 9.5l6 6 6-6',
  chevronLeft: 'M14.5 6l-6 6 6 6',
  chevronRight: 'M9.5 6l6 6-6 6',
  view2d: 'M4.5 4.5h15v15h-15z M4.5 12h7 M11.5 4.5v15',
  view3d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5',
  split: 'M3.5 5h17v14h-17z M12 5v14',
  file: 'M14 3H6.5v18h11V6.5z M14 3v3.5h3.5 M9 12h6 M9 16h6',
  walk: 'M13.5 3.5a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z M9 21l2.5-6.5 2.5 2.5v4 M7 12.5l3-3.5 3 2 3.5 1.5 M11.5 14.5L13 9',
  jump: 'M12 19V6 M6.5 11.5L12 6l5.5 5.5 M5 20.5h14',
  vr: 'M3.5 8.5h17v8h-5.5l-2-2.5h-2l-2 2.5H3.5z M8 12.2h.01 M16 12.2h.01',
  exit: 'M14 4.5h5.5v15H14 M10 8l-4 4 4 4 M6 12h10',
  sofa: 'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3 M2.5 12.5a1.5 1.5 0 0 1 3 0V15h13v-2.5a1.5 1.5 0 0 1 3 0V18h-19z M5 18v2 M19 18v2',
  rotateRight: 'M18.5 4.5v5h-5 M18.5 9.5A7.5 7.5 0 1 0 19.5 14',
  rotateLeft: 'M5.5 4.5v5h5 M5.5 9.5A7.5 7.5 0 1 1 4.5 14',
  duplicate: 'M8.5 8.5h11v11h-11z M15.5 8.5v-4h-11v11h4',
  resetSize: 'M4 9V4h5 M4 4l6 6 M20 15v5h-5 M20 20l-6-6',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M20 20l-4.8-4.8',
  photo: 'M3.5 8h4l1.8-2.5h5.4L16.5 8h4v11.5h-17z M12 10.5a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5z',
  lamp: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  /** Roller shutter, half way down. */
  shutter: 'M4 4.5h16 M5.5 4.5v15.5 M18.5 4.5v15.5 M5.5 7.5h13 M5.5 10.5h13 M5.5 13.5h13 M10.5 16.5l1.5 1.5 1.5-1.5',
  /** Light switch. */
  switch: 'M4.5 4.5h15v15h-15z M8.5 7.5h7v9h-7z M8.5 12h7',
  sliders: 'M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4',
  download: 'M12 4v11 M7.5 10.5L12 15l4.5-4.5 M5 19.5h14',
  /** Info ("i" in a circle): opens a short explanation. */
  info: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M12 11v5.5 M12 7.75h.01',
  /** The share symbol of iPhone and iPad (box with an arrow up). */
  share: 'M12 3.5v11 M8 7.5l4-4 4 4 M8.5 10.5H6v10h12v-10h-2.5',
  sparkle: 'M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2-5.2-1.8 5.2-1.8z M18.5 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z',
  /** A seedling: plants for the garden. */
  sprout: 'M12 21v-9 M12 12c0-3.6-2.6-6-7-6 0 4 2.6 6 7 6z M12 10c0-3 2.1-5.5 6.5-5.5 0 3.8-2.4 5.5-6.5 5.5z M7.5 21h9',
  /** Hill with an arrow up: heights of the terrain. */
  terrain: 'M2.5 19.5l5.5-7.5 4 4.5 3-3 6.5 6z M17.5 3.5v6 M15.5 5.5l2-2 2 2',
  /** House with a plus: things added to the house (canopy, balcony, technology). */
  houseAdd: 'M3.5 11L12 4l8.5 7 M5.5 9.5v10.5h6.5 M18 13.5v7 M14.5 17h7',
  pencil: 'M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5z M13.5 7l3.5 3.5',
  garden: 'M12 21v-6 M12 15c-4 0-6.5-2.5-6.5-6a6.5 6.5 0 0 1 13 0c0 3.5-2.5 6-6.5 6z M3.5 21h17 M9.5 11l2.5 2 2.5-3',
  floors: 'M3.5 9.5L12 4l8.5 5.5L12 15z M3.5 14.5L12 20l8.5-5.5',
  stairs: 'M3.5 20.5h4v-4h4v-4h4v-4h5 M3.5 20.5V16 M20.5 8.5V4',
  roof: 'M2.5 12.5L12 4l9.5 8.5 M5.5 10v10h13V10',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14',
  locate: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v4 M12 18v4 M2 12h4 M18 12h4',
  /** Vase with a twig: decoration. */
  decor: 'M8 12h8 M9 12c0 1.8-2 2.6-2 5 0 2 1.2 3.5 2.6 3.5h4.8c1.4 0 2.6-1.5 2.6-3.5 0-2.4-2-3.2-2-5 M12 12V4 M12 9.5c0-2.2 1.6-4 5-4 0 2.6-1.8 4-5 4z M12 7.5c0-2-1.6-3.7-4.8-3.7 0 2.4 1.7 3.7 4.8 3.7z',
  palette: 'M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.8 0-1 .8-1.6 1.8-1.6h2.2c2 0 3.2-1.4 3.2-3.4 0-4.1-3.6-7.5-8-7.5z M7.5 12h.01 M9.5 8h.01 M14.5 8h.01',
  /** Online mode (format 6). */
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3.5 9h17 M3.5 15h17 M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9s1.2-6.5 3.6-9z',
  /** Offline mode: nothing leaves the device. */
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.2 8.4-7.5 9.5-4.3-1.1-7.5-4.9-7.5-9.5V6z M8.8 12.2l2.3 2.3 4.2-4.5',
  /** Plot ("Grundstück"): boundary with corner stones. */
  plot: 'M4.5 7.5L10 4l9.5 3.5-1.5 11.5-12 1.5z M4.5 7.5h.01 M10 4h.01 M19.5 7.5h.01 M18 19h.01 M6 20.5h.01',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
