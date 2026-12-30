import { partOutline } from '../catalog/shapes';
import { frontOutline, frontReach, lineColor, mixColor, planParts, seenFromFront } from '../catalog/symbol';
import type { CatalogItem } from '../catalog/types';

/**
 * Picture of a catalog item as a small SVG, drawn from the same parts as the plan symbol and the 3D model: from
 * above like in the plan, or from the front where that says more (lamps, mirrors, cupboards).
 */
export function ItemSymbol({ item, size = 64, front = seenFromFront(item) }: { item: CatalogItem; size?: number; front?: boolean }) {
  return front ? <FrontSymbol item={item} size={size} /> : <TopSymbol item={item} size={size} />;
}

const LINE = { strokeWidth: 1, strokeLinejoin: 'round' as const, vectorEffect: 'non-scaling-stroke' as const };

function FrontSymbol({ item, size }: { item: CatalogItem; size: number }) {
  const outlines = [...item.parts].sort((a, b) => frontReach(a) - frontReach(b)).map((part) => ({ part, points: frontOutline(part) }));
  const all = outlines.flatMap((entry) => entry.points);
  const left = Math.min(...all.map((p) => p.x));
  const right = Math.max(...all.map((p) => p.x));
  const top = Math.min(...all.map((p) => p.y));
  const bottom = Math.max(...all.map((p) => p.y));
  const extent = Math.max(right - left, bottom - top) * 1.12;
  return (
    <svg
      className="item-symbol"
      width={size}
      height={size}
      viewBox={[(left + right - extent) / 2, (top + bottom - extent) / 2, extent, extent].map((value) => value.toFixed(1)).join(' ')}
      aria-hidden="true"
    >
      {outlines.map(({ part, points }, index) => (
        <polygon key={index} points={pointList(points)} fill={part.color} fillOpacity={part.opacity ?? 1} stroke={lineColor(part.color)} {...LINE} />
      ))}
    </svg>
  );
}

function TopSymbol({ item, size }: { item: CatalogItem; size: number }) {
  const padding = Math.max(item.width, item.depth) * 0.08;
  const viewBox = `${-item.width / 2 - padding} ${-item.depth / 2 - padding} ${item.width + 2 * padding} ${item.depth + 2 * padding}`;
  return (
    <svg className="item-symbol" width={size} height={size} viewBox={viewBox} aria-hidden="true">
      {planParts(item).map((part, index) => {
        const outline = partOutline(part);
        const common = { ...LINE, stroke: lineColor(part.color) };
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
