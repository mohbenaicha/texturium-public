import './StatusBar.css';

export type UvStatus = 'file' | 'generated' | 'none';

export interface StatusBarProps {
  triangleCount: number | null; // null when no model is loaded
  vertexCount: number | null;
  uvStatus: UvStatus;
  debugLabel: string | null; // set while a debug projection is shown
}

const UV_TEXT: Record<UvStatus, string> = { file: 'UV: from file', generated: 'UV: generated', none: 'UV: none' };

const formatCount = (count: number): string => count.toLocaleString('en-US');

// Triangle and vertex counts, the UV status and the debug-projection label (R10).
export function StatusBar({ triangleCount, vertexCount, uvStatus, debugLabel }: StatusBarProps): React.JSX.Element {
  return (
    <footer className="status-bar" data-testid="status-bar">
      {triangleCount === null || vertexCount === null ? (
        <span>No model</span>
      ) : (
        <>
          <span>Triangles {formatCount(triangleCount)}</span>
          <span>Vertices {formatCount(vertexCount)}</span>
        </>
      )}
      <span>{UV_TEXT[uvStatus]}</span>
      {debugLabel !== null && (
        <span className="status-bar__debug" data-testid="status-debug">
          {debugLabel}
        </span>
      )}
    </footer>
  );
}
