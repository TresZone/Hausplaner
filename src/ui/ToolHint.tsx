import { useEffect, useState } from 'react';
import type { ToolId } from '../editor2d/editorState';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon, type IconName } from './icons';
import { hintSeen, markHintSeen } from './preferences';

const HINTS: Record<ToolId, { icon: IconName; title: string; text: string }> = {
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
    text: 'Wähle oben die Art der Fläche (Rasen, Terrasse, Weg, Kies, Beet, Wasser) und tippe die Ecken nacheinander. Ein Tipp auf den ersten Punkt oder „Fertig“ schließt die Fläche. Mit „Hecke ziehen“ setzt du Punkte entlang der Hecke, sie wächst passend mit. Bäume, Sträucher und Gartenmöbel gibt es über „Pflanzen & Gartenmöbel“. Der Garten gehört zum Erdgeschoss.',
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
  const tool = useStore(editor, (s) => s.tool);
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
