import { partOutline } from '../catalog/shapes';
import { mixColor, planParts } from '../catalog/symbol';
import type { CatalogItem, Part } from '../catalog/types';

/**
 * A switch or socket as one sees it on the wall: its parts from the front, the ones in front last. All of them are
 * plates and discs (see items/switches.ts), so rectangles and circles are enough.
 */
function DeviceSymbol({ item, size }: { item: CatalogItem; size: number }) {
  const extent = Math.max(item.width, item.height) * 1.12;
  const front = (part: Part) => part.y + (part.pitch ? part.h : part.d) / 2;
  return (
    <svg className="item-symbol" width={size} height={size} viewBox={`${-extent / 2} ${-item.height / 2 - extent / 2} ${extent} ${extent}`} aria-hidden="true">
      {[...item.parts].sort((a, b) => front(a) - front(b)).map((part, index) => {
        const common = { fill: part.color, stroke: mixColor(part.color, '#000000', 0.4), strokeWidth: 0.8, vectorEffect: 'non-scaling-stroke' as const };
        return part.pitch ? (
          <ellipse key={index} cx={part.x} cy={-part.z - part.h / 2} rx={part.w / 2} ry={part.d / 2} {...common} />
        ) : (
          <rect key={index} x={part.x - part.w / 2} y={-part.z - part.h} width={part.w} height={part.h} rx={Math.min(part.w, part.h) * 0.07} {...common} />
        );
      })}
    </svg>
  );
}

/** Top view of a catalog item as a small SVG, drawn from the same parts as the plan symbol and the 3D model. */
export function ItemSymbol({ item, size = 64 }: { item: CatalogItem; size?: number }) {
  if (item.device && item.mount !== 'ceiling') return <DeviceSymbol item={item} size={size} />;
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
