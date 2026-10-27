import './ViewportStats.css';

const formatCount = (count: number): string => count.toLocaleString('en-US');

// The shown model's size, on two lines under the viewport's corner buttons. Nothing is drawn while there is no model.
export function ViewportStats({ triangleCount, vertexCount }: { triangleCount: number | null; vertexCount: number | null }): React.JSX.Element | null {
  if (triangleCount === null || vertexCount === null) return null;
  return (
    <div className="viewport-stats" data-testid="viewport-stats">
      <span>Triangles {formatCount(triangleCount)}</span>
      <span>Vertices {formatCount(vertexCount)}</span>
    </div>
  );
}
