import { useEffect, useRef, useState } from 'react';
import { type ToolId, isCatalogTool } from '../editor2d/editorState';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon, type IconName } from './icons';
import { COMPACT_QUERY } from './preferences';
import { useMediaQuery } from './useMediaQuery';

export interface ToolInfo {
  readonly id: ToolId;
  readonly icon: IconName;
  readonly label: string;
  readonly shortcut: string;
  readonly title: string;
}

/** All main tools in their order on screen (also offered as start tool in the settings). */
export const TOOLS: readonly ToolInfo[] = [
  { id: 'select', icon: 'select', label: 'Auswählen', shortcut: 'V', title: 'Auswählen und verschieben' },
  { id: 'wall', icon: 'wall', label: 'Wand', shortcut: 'W', title: 'Wände zeichnen' },
  { id: 'door', icon: 'door', label: 'Tür', shortcut: 'T', title: 'Tür in eine Wand setzen' },
  { id: 'window', icon: 'window', label: 'Fenster', shortcut: 'N', title: 'Fenster in eine Wand setzen' },
  { id: 'furniture', icon: 'sofa', label: 'Einrichten', shortcut: 'M', title: 'Einrichten: Möbel, Lampen, Schalter, Deko und Technik einfügen' },
  { id: 'stairs', icon: 'stairs', label: 'Treppe', shortcut: 'S', title: 'Treppe einsetzen: gerade, L-Form, Wendeltreppe oder nach Maß mit Podest' },
  { id: 'site', icon: 'garden', label: 'Garten', shortcut: 'G', title: 'Garten: Rasen, Terrasse, Weg, Kies, Beet, Wasser zeichnen, Hecken ziehen, Pflanzen einfügen' },
];

export const toolInfo = (id: ToolId): ToolInfo => TOOLS.find((tool) => tool.id === id) ?? TOOLS[0]!;

export type ToolGroupId = 'select' | 'build' | 'furniture' | 'site';

export interface ToolGroup {
  readonly id: ToolGroupId;
  readonly label: string;
  readonly title: string;
  readonly tools: readonly ToolId[];
}

/**
 * Phones and small windows: seven tools do not fit side by side in big buttons, so the building tools
 * (wall, door, window, stairs) share one button "Bauen" that opens a small picker. Four big buttons remain.
 */
export const TOOL_GROUPS: readonly ToolGroup[] = [
  { id: 'select', label: 'Auswählen', title: 'Auswählen und verschieben', tools: ['select'] },
  { id: 'build', label: 'Bauen', title: 'Bauen: Wand, Tür, Fenster oder Treppe', tools: ['wall', 'door', 'window', 'stairs'] },
  { id: 'furniture', label: 'Einrichten', title: 'Einrichten: Möbel, Lampen, Schalter, Deko und Technik', tools: ['furniture'] },
  { id: 'site', label: 'Garten', title: 'Garten: Flächen, Hecken und Pflanzen', tools: ['site'] },
];

export function groupOfTool(tool: ToolId): ToolGroup {
  return TOOL_GROUPS.find((group) => group.tools.includes(tool)) ?? TOOL_GROUPS[0]!;
}

/**
 * What a group button shows: the active tool of the group (e.g. "Tür"), otherwise the group's name with the
 * icon of the tool used last in it, so the button always looks like the tool one tap brings back.
 */
export function groupButtonFace(group: ToolGroup, activeTool: ToolId, lastUsed: ToolId): { icon: IconName; label: string } {
  if (group.tools.length === 1) {
    const only = toolInfo(group.tools[0]!);
    return { icon: only.icon, label: only.label };
  }
  if (group.tools.includes(activeTool)) {
    const active = toolInfo(activeTool);
    return { icon: active.icon, label: active.label };
  }
  const last = toolInfo(group.tools.includes(lastUsed) ? lastUsed : group.tools[0]!);
  return { icon: last.icon, label: group.label };
}

/** Main tools. A vertical rail on large screens; on phones four big buttons with a picker for "Bauen". */
export function ToolRail() {
  const compact = useMediaQuery(COMPACT_QUERY);
  return compact ? <CompactToolBar /> : <FullToolRail />;
}

function FullToolRail() {
  const { editor } = useServices();
  const tool = useStore(editor, (s) => s.tool);
  return (
    <nav className="toolrail" aria-label="Werkzeuge" data-tour="toolrail">
      {TOOLS.map((item) => (
        <button
          key={item.id}
          className={tool === item.id ? 'active' : undefined}
          aria-pressed={tool === item.id}
          onClick={() => editor.chooseTool(item.id)}
          title={`${item.title} (${item.shortcut})`}
          data-tour={`tool-${item.id}`}
        >
          <Icon name={item.icon} size={24} />
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

function CompactToolBar() {
  const { editor } = useServices();
  const tool = useStore(editor, (s) => s.tool);
  const [openGroup, setOpenGroup] = useState<ToolGroupId | null>(null);
  // Remembers the building tool used last, so "Bauen" shows its icon while another group is active
  const [lastBuildTool, setLastBuildTool] = useState<ToolId>('wall');
  const ref = useRef<HTMLElement>(null);
  // Set while "Bauen" opens and closes the catalog at the same time: that tool change keeps the picker open
  const keepPicker = useRef(false);

  useEffect(() => {
    if (groupOfTool(tool).id === 'build') setLastBuildTool(tool);
    if (keepPicker.current) keepPicker.current = false;
    else setOpenGroup(null);
  }, [tool]);

  useEffect(() => {
    if (!openGroup) return;
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpenGroup(null);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpenGroup(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [openGroup]);

  const activeGroup = groupOfTool(tool).id;
  const pickerGroup = TOOL_GROUPS.find((group) => group.id === openGroup);

  return (
    <nav className="toolrail compact-tools" aria-label="Werkzeuge" data-tour="toolrail" ref={ref}>
      {TOOL_GROUPS.map((group) => {
        const face = groupButtonFace(group, tool, lastBuildTool);
        const multiple = group.tools.length > 1;
        const active = activeGroup === group.id;
        return (
          <button
            key={group.id}
            className={`${active ? 'active' : ''}${multiple ? ' has-picker' : ''}${openGroup === group.id ? ' open' : ''}`}
            aria-pressed={active}
            aria-haspopup={multiple ? 'menu' : undefined}
            aria-expanded={multiple ? openGroup === group.id : undefined}
            onClick={() => {
              if (multiple) {
                const opening = openGroup !== group.id;
                setOpenGroup(opening ? group.id : null);
                // The picker and the furniture sheet would cover each other: opening "Bauen" closes the catalog
                if (opening && isCatalogTool(tool)) {
                  keepPicker.current = true;
                  editor.chooseTool('select', true);
                }
              } else if (active && isCatalogTool(group.tools[0]!)) {
                // A second tap on "Einrichten" closes the catalog again
                editor.chooseTool('select', true);
              } else editor.chooseTool(group.tools[0]!, true);
            }}
            title={group.title}
            data-tour={`tool-group-${group.id}`}
          >
            <Icon name={face.icon} size={26} />
            <span>{face.label}</span>
            {multiple && (
              <span className="picker-mark" aria-hidden="true">
                <Icon name="chevronUp" size={14} />
              </span>
            )}
          </button>
        );
      })}
      {pickerGroup && (
        <div className="tool-picker" role="menu" aria-label={pickerGroup.label}>
          <div className="tool-picker-title">{pickerGroup.label}</div>
          <div className="tool-picker-grid">
            {pickerGroup.tools.map((id) => {
              const info = toolInfo(id);
              return (
                <button
                  key={id}
                  role="menuitemradio"
                  aria-checked={tool === id}
                  className={tool === id ? 'active' : undefined}
                  onClick={() => {
                    editor.chooseTool(id, true);
                    setOpenGroup(null);
                  }}
                  title={info.title}
                  data-tour={`tool-${id}`}
                >
                  <Icon name={info.icon} size={28} />
                  <span>{info.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </nav>
  );
}
