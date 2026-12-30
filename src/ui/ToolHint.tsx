import { useEffect, useState } from 'react';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon, type IconName } from './icons';
import { type HintId, hintSeen, markHintSeen } from './preferences';

export const HINTS: Record<HintId, { icon: IconName; title: string; text: string }> = {
  wall: {
    icon: 'wall',
    title: 'Wände zeichnen',
    text: 'Punkt für Punkt tippen. Ein Tipp auf den ersten Punkt schließt den Raum.',
  },
  door: {
    icon: 'door',
    title: 'Tür einsetzen',
    text: 'Auf eine Wand tippen. Die Tür öffnet zu der Seite, auf der du tippst.',
  },
  window: {
    icon: 'window',
    title: 'Fenster einsetzen',
    text: 'Auf eine Wand tippen. Die Größe wählst du oben.',
  },
  select: {
    icon: 'select',
    title: 'Auswählen',
    text: 'Antippen wählt aus, Ziehen verschiebt.',
  },
  site: {
    icon: 'garden',
    title: 'Garten gestalten',
    text: 'Oben wählen, was du zeichnen willst, dann die Ecken nacheinander antippen.',
  },
  height: {
    icon: 'terrain',
    title: 'Höhenpunkte setzen',
    text: 'Stellen antippen, deren Höhe du kennst, und die Höhe im Panel eintragen. ±0 ist der Fußboden im Erdgeschoss.',
  },
  stairs: {
    icon: 'stairs',
    title: 'Treppe einsetzen',
    text: 'Treppe wählen und in den Plan setzen. Die Öffnung in der Decke entsteht von selbst.',
  },
  furniture: {
    icon: 'sofa',
    title: 'Einrichten',
    text: 'Etwas aus dem Katalog wählen und in den Plan setzen. Danach ziehen, drehen oder die Größe ändern.',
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
