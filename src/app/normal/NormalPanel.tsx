import { useEffect, useRef, useState } from 'react';
import type { PixelPicture } from '../../generation/normal/uprightTypes';
import { Tooltip } from '../../ui-kit';
import { drawNormalPreview } from './drawNormalPreview';
import { EnlargedNormalPreview } from './EnlargedNormalPreview';
import type { ReauthorState } from './reauthorTypes';
import './NormalPanel.css';

interface NormalPanelProps {
  state: ReauthorState;
  preview: PixelPicture | null;
  encodePng: (picture: PixelPicture) => Promise<Blob>; // for the enlarged view
}

const statusOf = (state: ReauthorState): string => {
  if (state.phase === 'loading') return 'Loading…';
  if (state.running !== null || state.waiting !== null) return 'Updating…';
  if (state.save === 'writing' || state.save === 'writingDirty') return 'Saving…';
  return '';
};

const PREVIEW_SIDE = 256; // canvas pixels; CSS scales it to the panel's width

/**
 * normal-reauthor R3: the open normal map's part of the Projections tab: a fixed-size preview with the status overlaid on it, and a click to enlarge it. The controls are in the NormalToolbar over the viewport.
 */
export function NormalPanel({ state, preview, encodePng }: NormalPanelProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [enlarged, setEnlarged] = useState<PixelPicture | null>(null); // the picture shown in the large viewer
  useEffect(() => {
    if (canvasRef.current !== null) drawNormalPreview(canvasRef.current, preview);
  }, [preview]);

  const status = statusOf(state);
  return (
    <section className="normal-panel" data-tutorial="normal-panel" aria-label="Normal map">
      <h3 className="normal-panel__title">Normal map</h3>
      <div className="normal-panel__preview">
        <Tooltip heading="Normal map" text="Click to enlarge.">
          <button type="button" className="normal-panel__enlarge" aria-label="Enlarge normal map preview" disabled={preview === null} onClick={() => setEnlarged(preview)}>
            <canvas ref={canvasRef} className="normal-panel__canvas" width={PREVIEW_SIDE} height={PREVIEW_SIDE} aria-label="Normal map preview" />
          </button>
        </Tooltip>
        <p className="normal-panel__status" role="status">{status}</p>
      </div>
      {enlarged !== null && <EnlargedNormalPreview picture={enlarged} encodePng={encodePng} onClose={() => setEnlarged(null)} />}
    </section>
  );
}
