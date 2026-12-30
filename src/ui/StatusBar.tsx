import type { SnapKind } from '../editor2d/snapping';
import { formatDegrees, formatMeters } from '../utils/format';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';

const SNAP_LABELS: Record<SnapKind, string> = {
  none: '',
  grid: 'Raster',
  endpoint: 'Wandende',
  wall: 'Auf Wand',
  angle: 'Winkel',
  boundary: 'Grundstücksgrenze',
};

export function StatusBar() {
  const { editor } = useServices();
  const cursor = useStore(editor, (s) => s.cursor);
  const snapKind = useStore(editor, (s) => s.snapKind);
  const draft = useStore(editor, (s) => s.draft);
  const scale = useStore(editor, (s) => s.view.scale);
  const tool = useStore(editor, (s) => s.tool);
  const placing = useStore(editor, (s) => s.placingItemId !== null);
  const hedge = useStore(editor, (s) => s.siteKind === 'hedge');
  const heightPoint = useStore(editor, (s) => s.siteKind === 'height');

  // Short hint in the bar; the long one with every option shows as tooltip
  const hints: Record<typeof tool, readonly [string, string]> = {
    wall: draft
      ? ['Klick: nächster Punkt · Länge tippen + Enter · Esc beendet', 'Klicken für nächsten Punkt · Länge tippen + Enter · Doppelklick/Rechtsklick/Esc beendet']
      : ['Klicken, um eine Wand zu beginnen', 'Klicken, um eine Wand zu beginnen'],
    door: ['Auf eine Wand klicken', 'Auf eine Wand klicken, um eine Tür einzusetzen · die Tür öffnet zur Seite des Mauszeigers'],
    window: ['Auf eine Wand klicken', 'Auf eine Wand klicken, um ein Fenster einzusetzen'],
    select: [
      'Klick wählt aus · ziehen verschiebt',
      'Element anklicken · Shift+Klick für Mehrfachauswahl · ziehen zum Verschieben · R dreht Möbel · Shift + rechte Maustaste dreht die Ansicht',
    ],
    site: heightPoint
      ? ['Klick setzt einen Höhenpunkt', 'Klicken setzt einen Höhenpunkt · Höhe im Seitenpanel eintragen (±0 = Fußboden Erdgeschoss) · Punkte mit „Auswählen“ verschieben']
      : hedge
      ? ['Punkte entlang der Linie · Enter beendet', 'Punkte entlang der Linie klicken · Doppelklick oder Enter beendet, Klick auf den ersten Punkt schließt den Ring · Esc bricht ab']
      : ['Ecken nacheinander · erster Punkt schließt', 'Punkt für Punkt klicken · Klick auf den ersten Punkt, Doppelklick oder Enter schließt die Fläche · Esc bricht ab'],
    furniture: placing
      ? ['Klick legt ab · Esc bricht ab', 'Klicken legt es ab · an einer Wand dreht es sich passend · Shift = ohne Magnet · Esc bricht ab']
      : ['Im Katalog wählen', 'Im Katalog auswählen, was in den Plan soll · ein Klick im Plan wählt dort etwas aus'],
    stairs: placing
      ? ['Klick legt die Treppe ab', 'Klicken legt die Treppe ab · sie reicht genau bis zum Geschoss darüber · Esc bricht ab']
      : ['Treppe in der Liste wählen', 'Treppe in der Liste auswählen'],
  };
  const [hint, longHint] = hints[tool];

  return (
    <footer className="statusbar">
      <span className="coords">
        {cursor ? `X ${Math.round(cursor.x)} cm · Y ${Math.round(cursor.y)} cm` : '–'}
      </span>
      {draft && (
        <span className="draft">
          Länge {formatMeters(draft.length)} · Winkel {formatDegrees(Math.round(draft.angle * 10) / 10)}
          {draft.typedLength && <b> · Eingabe: {draft.typedLength} cm ⏎</b>}
        </span>
      )}
      {snapKind !== 'none' && <span className="snap">⌖ {SNAP_LABELS[snapKind]}</span>}
      <span className="hint" title={longHint}>
        {hint}
      </span>
      <span className="zoom">1 m = {Math.round(scale * 100)} px</span>
    </footer>
  );
}
