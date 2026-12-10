import { useEffect, useState } from 'react';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon, type IconName } from './icons';
import { type HintId, hintSeen, markHintSeen } from './preferences';

export const HINTS: Record<HintId, { icon: IconName; title: string; text: string }> = {
  wall: {
    icon: 'wall',
    title: 'Wände zeichnen',
    text: 'Tippe oder klicke Punkt für Punkt. Ein Klick auf den ersten Punkt schließt den Raum. Beenden mit „Fertig“, Doppelklick, Rechtsklick oder lange drücken. Mit zwei Fingern zoomst und verschiebst du.',
  },
  door: {
    icon: 'door',
    title: 'Tür einsetzen',
    text: 'Tippe auf eine Wand. Die Tür öffnet zu der Seite, auf der du tippst. Breite und Höhe stellst du oben ein.',
  },
  window: {
    icon: 'window',
    title: 'Fenster einsetzen',
    text: 'Tippe auf eine Wand. Größe und Höhe über dem Boden stellst du oben ein.',
  },
  select: {
    icon: 'select',
    title: 'Auswählen',
    text: 'Antippen wählt Wand, Tür, Fenster, Möbel oder Raum aus. Ziehen verschiebt. Die Eigenschaften stehen im Panel.',
  },
  site: {
    icon: 'garden',
    title: 'Garten gestalten',
    text: 'Wähle oben bei „Fläche“ die Art (Rasen, Terrasse, Weg, Kies, Beet, Wasser …) und tippe die Ecken nacheinander. Ein Tipp auf den ersten Punkt oder „Fertig“ schließt die Fläche. Mit „Hecke“ setzt du Punkte entlang der Hecke, sie wächst passend mit. Bäume, Sträucher und Gartenmöbel gibt es über „Pflanzen & Möbel“. Der Garten gehört zum Erdgeschoss.',
  },
  height: {
    icon: 'terrain',
    title: 'Höhenpunkte setzen',
    text: 'Tippe auf Stellen, deren Höhe du kennst, zum Beispiel die Ecken des Grundstücks und die Straße (aus dem Lageplan oder vom Vermesser). Die Höhe trägst du danach im Panel ein: ±0 ist der Fußboden im Erdgeschoss, tiefer liegt das Gelände bei negativen Zahlen. Zwischen den Punkten entsteht der Hang.',
  },
  stairs: {
    icon: 'stairs',
    title: 'Treppe einsetzen',
    text: 'Wähle eine Treppe und klicke in den Plan (am Handy landet sie in der Mitte). Sie reicht genau bis zum Geschoss darüber, dort entsteht automatisch die Öffnung in der Decke. Drehen und verschieben wie bei Möbeln.',
  },
  furniture: {
    icon: 'sofa',
    title: 'Möbel einrichten',
    text: 'Wähle im Katalog ein Möbelstück und klicke in den Plan (am Handy landet es in der Mitte). Danach verschieben, am runden Griff drehen, an den Ecken die Größe ändern. Sofa, Bett und Schränke stellen sich an Wänden von selbst richtig hin.',
  },
};

/** Short explanation the first time a tool is used (can be shown again with the help button). */
export function ToolHint({ forceOpen, onClose }: { forceOpen: boolean; onClose: () => void }) {
  const { editor } = useServices();
  // Height points get their own hint, they are not about drawing the garden
  const tool = useStore(editor, (s): HintId => (s.tool === 'site' && s.siteKind === 'height' ? 'height' : s.tool));
  const [visible, setVisible] = useState(() => !hintSeen(tool));

  useEffect(() => setVisible(!hintSeen(tool)), [tool]);
  useEffect(() => {
    if (forceOpen) setVisible(true);
  }, [forceOpen]);

  if (!visible) return null;
  const hint = HINTS[tool];
  const close = () => {
    markHintSeen(tool);
    setVisible(false);
    onClose();
  };
  return (
    <div className="tool-hint" role="note">
      <span className="tool-hint-icon">
        <Icon name={hint.icon} />
      </span>
      <div>
        <strong>{hint.title}</strong>
        <p>{hint.text}</p>
      </div>
      <button className="icon-button" onClick={close} aria-label="Hinweis schließen" title="Verstanden">
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}
