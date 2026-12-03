import type { ToolId } from '../editor2d/editorState';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon, type IconName } from './icons';

const TOOLS: ReadonlyArray<{ id: ToolId; icon: IconName; label: string; shortcut: string; title: string }> = [
  { id: 'select', icon: 'select', label: 'Auswählen', shortcut: 'V', title: 'Auswählen und verschieben' },
  { id: 'wall', icon: 'wall', label: 'Wand', shortcut: 'W', title: 'Wände zeichnen' },
  { id: 'door', icon: 'door', label: 'Tür', shortcut: 'T', title: 'Tür in eine Wand setzen' },
  { id: 'window', icon: 'window', label: 'Fenster', shortcut: 'N', title: 'Fenster in eine Wand setzen' },
  { id: 'furniture', icon: 'sofa', label: 'Möbel', shortcut: 'M', title: 'Möbel und Treppen aus dem Katalog einfügen' },
  { id: 'site', icon: 'garden', label: 'Garten', shortcut: 'G', title: 'Gartenflächen zeichnen: Rasen, Terrasse, Weg, Kies, Beet, Wasser' },
];

/** Main tools. A vertical rail on large screens, a bottom bar on phones (see styles.css). */
export function ToolRail() {
  const { editor } = useServices();
  const tool = useStore(editor, (s) => s.tool);
  return (
    <nav className="toolrail" aria-label="Werkzeuge">
      {TOOLS.map((item) => (
        <button
          key={item.id}
          className={tool === item.id ? 'active' : undefined}
          aria-pressed={tool === item.id}
          onClick={() => editor.set({ tool: item.id })}
          title={`${item.title} (${item.shortcut})`}
        >
          <Icon name={item.icon} size={24} />
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
