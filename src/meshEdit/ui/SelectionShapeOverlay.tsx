import { useStore, type StoreApi } from 'zustand';
import type { MeshEditState } from '../meshEditStore';

// R7: the rectangle or free-form shape being drawn, over the viewport (the points are canvas pixels).
export function SelectionShapeOverlay({ store }: { store: StoreApi<MeshEditState> }): React.JSX.Element | null {
  const shape = useStore(store, (state) => state.shape);
  if (shape === null || shape.points.length < 2) return null;
  const first = shape.points[0]!;
  const last = shape.points[shape.points.length - 1]!;
  return (
    <svg className="mesh-selection-shape" data-testid="mesh-selection-shape" aria-hidden="true">
      {shape.kind === 'box' ? (
        <rect x={Math.min(first.x, last.x)} y={Math.min(first.y, last.y)} width={Math.abs(last.x - first.x)} height={Math.abs(last.y - first.y)} />
      ) : (
        <polygon points={shape.points.map((point) => `${point.x},${point.y}`).join(' ')} />
      )}
    </svg>
  );
}
