import { partOutline } from '../catalog/shapes';
import { mixColor, planParts } from '../catalog/symbol';
import type { CatalogItem } from '../catalog/types';

/** Top view of a catalog item as a small SVG, drawn from the same parts as the plan symbol and the 3D model. */
export function ItemSymbol({ item, size = 64 }: { item: CatalogItem; size?: number }) {
  const padding = Math.max(item.width, item.depth) * 0.08;
  const viewBox = `${-item.width / 2 - padding} ${-item.depth / 2 - padding} ${item.width + 2 * padding} ${item.depth + 2 * padding}`;
  return (
    <svg className="item-symbol" width={size} height={size} viewBox={viewBox} aria-hidden="true">
      {planParts(item).map((part, index) => {
        const outline = partOutline(part);
        const stroke = mixColor(part.color, '#000000', 0.4);
        const common = { stroke, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const };
        return (
          <g key={index}>
            <polygon points={pointList(outline.outer)} fill={part.color} fillOpacity={part.opacity ?? 1} {...common} />
            {outline.hollow && <polygon points={pointList(outline.hollow)} fill={mixColor(part.color, '#5f7280', 0.15)} {...common} />}
          </g>
        );
      })}
    </svg>
  );
}

const pointList = (points: readonly { x: number; y: number }[]) => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
