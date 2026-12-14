import { useId, useState } from 'react';
import {
  colorMaterialId,
  findSurfaceMaterial,
  MATERIAL_GROUPS,
  type MaterialGroup,
  SURFACE_MATERIALS,
  type SurfaceMaterial,
} from '../catalog/materials';
import { generateTexturePixels } from '../catalog/texturePixels';
import type { MaterialChange } from '../model/commands';
import { Icon } from './icons';

const THUMBNAIL_SIZE = 64;
const thumbnails = new Map<string, string>();

/**
 * Small preview image of a material: the generated color texture, lightly shaded with its
 * normal map so joints and grain are visible. Cached per material.
 */
export function materialThumbnail(material: SurfaceMaterial): string {
  const key = `${material.id}|${material.color}`;
  const cached = thumbnails.get(key);
  if (cached) return cached;
  const pixels = generateTexturePixels(material, THUMBNAIL_SIZE);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = THUMBNAIL_SIZE;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const image = context.createImageData(THUMBNAIL_SIZE, THUMBNAIL_SIZE);
  for (let i = 0; i < pixels.color.length; i += 4) {
    // Light from the top left: brighter where the surface tilts towards it
    const nx = pixels.normal[i]! / 127.5 - 1;
    const ny = pixels.normal[i + 1]! / 127.5 - 1;
    const shade = 1 + 0.35 * (-nx * 0.6 + ny * 0.6);
    image.data[i] = pixels.color[i]! * shade;
    image.data[i + 1] = pixels.color[i + 1]! * shade;
    image.data[i + 2] = pixels.color[i + 2]! * shade;
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  const url = canvas.toDataURL('image/png');
  thumbnails.set(key, url);
  return url;
}

export interface MaterialPickerProps {
  readonly label: string;
  readonly floor?: boolean;
  /** Current material id; undefined = default; "mixed" = several selected surfaces differ. */
  readonly value: string | undefined | 'mixed';
  /** Material used when none is set (shown as "Standard"). */
  readonly fallbackId: string;
  /** Groups to offer, in order (all when omitted). */
  readonly groups?: readonly MaterialGroup[];
  /** mergeKey is set while the color is being dragged, so one drag becomes one undo step. */
  readonly onChange: (material: MaterialChange, mergeKey?: string) => void;
}

/** A surface row (preview + name) that opens a grid of materials, a free color and "Standard". */
export function MaterialPicker({ label, floor, value, fallbackId, groups, onChange }: MaterialPickerProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const mixed = value === 'mixed';
  const current = findSurfaceMaterial(mixed ? undefined : value, fallbackId);
  const isDefault = value === undefined;
  const offered = groups ? MATERIAL_GROUPS.filter((g) => groups.includes(g.id)).sort((a, b) => groups.indexOf(a.id) - groups.indexOf(b.id)) : MATERIAL_GROUPS;
  const customColor = !mixed && value?.startsWith('color:') ? current.color : '#d9d4ca';

  const choose = (material: MaterialChange, mergeKey?: string) => onChange(material, mergeKey);

  return (
    <div className={`material-picker${open ? ' open' : ''}`}>
      <button
        className="material-current"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
      >
        <span className="material-label">{label}</span>
        <span className="material-value">
          {mixed ? (
            <span className="material-swatch mixed" aria-hidden="true" />
          ) : (
            <img className="material-swatch" src={materialThumbnail(current)} alt="" />
          )}
          <span className="material-name">
            {mixed ? 'Verschieden' : current.name}
            {isDefault && <em> · Standard</em>}
          </span>
          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} />
        </span>
      </button>
      {open && (
        <div className="material-options" id={panelId} role="group" aria-label={`${label}: Material wählen`}>
          {offered.map((group) => (
            <div key={group.id} className="material-group">
              <span className="material-group-name">{group.name}</span>
              <div className="material-grid">
                {SURFACE_MATERIALS.filter((m) => m.group === group.id && (!m.floorOnly || floor)).map((material) => {
                  const selected = !mixed && current.id === material.id && !isDefault;
                  return (
                    <button
                      key={material.id}
                      className={`material-option${selected ? ' selected' : ''}`}
                      onClick={() => choose(material.id)}
                      title={material.name}
                      aria-label={material.name}
                      aria-pressed={selected}
                    >
                      <img src={materialThumbnail(material)} alt="" />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="material-extra">
            <label className="material-color" title="Eigene Farbe wählen">
              <input
                type="color"
                value={customColor}
                onChange={(e) => choose(colorMaterialId(e.target.value), `color-${panelId}`)}
                aria-label="Eigene Farbe"
              />
              <span>Eigene Farbe</span>
            </label>
            <button onClick={() => choose(null)} disabled={isDefault} title="Zurück zum Standardmaterial">
              <Icon name="resetSize" size={18} />
              Standard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
