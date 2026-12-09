import { useId, useState } from 'react';
import { Button, LoadingOverlay, Select, Slider } from '../../ui-kit';
import type { UvOverlayChoice } from '../shellStore';
import { ConfirmReunwrapDialog } from './ConfirmReunwrapDialog';
import type { UvLayoutState } from './useUvLayout';
import { UvWireframe } from './UvWireframe';
import './UvTab.css';

export interface UvTabProps {
  state: UvLayoutState;
  zoom: number; // percent
  onZoomChange: (zoom: number) => void;
  overlay: UvOverlayChoice;
  onOverlayChange: (overlay: UvOverlayChoice) => void;
  coverageAvailable: boolean; // a projection set exists, so the coverage picture can be asked for
  onGenerateUv?: () => void; // no handler: the button is shown but disabled
  onReunwrap?: () => void;
}

const OVERLAY_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'coverage', label: 'Coverage' },
];

// The UV tab: the model's UV layout as a wireframe with zoom and overlay, its overlap warnings, and the Generate UV / Re-unwrap actions.
export function UvTab({ state, zoom, onZoomChange, overlay, onOverlayChange, coverageAvailable, onGenerateUv, onReunwrap }: UvTabProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false);
  const warningsId = useId();

  if (state.status === 'idle') return <p className="uv-tab__note">No model loaded.</p>;
  if (state.status === 'loading') {
    return (
      <div className="uv-tab__loading">
        <LoadingOverlay label="Reading UVs" />
      </div>
    );
  }
  if (state.status === 'failed') return <p className="uv-tab__note" role="alert">{state.message}</p>;

  const { layout } = state;
  if (!layout.hasUvs) {
    return (
      <div className="uv-tab" data-tutorial="uv-tab">
        <p className="uv-tab__headline">No UVs yet</p>
        <p className="uv-tab__note">Projection needs a UV layout to bake into. Generate one to continue.</p>
        <Button variant="primary" disabled={onGenerateUv === undefined} onClick={() => onGenerateUv?.()}>Generate UV</Button>
      </div>
    );
  }

  const warnings = layout.overlap?.warnings ?? [];
  return (
    <div className="uv-tab" data-tutorial="uv-tab">
      <Slider label="Zoom" hint="Enlarges the UV layout so small islands are easier to see." value={zoom} min={100} max={800} step={25} onChange={onZoomChange} format={(value) => `${value}%`} />
      <Select label="Overlay" title="Coverage tints the layout by how well the projections cover it." options={OVERLAY_OPTIONS} value={overlay} onChange={(value) => onOverlayChange(value === 'coverage' ? 'coverage' : 'none')} disabled={!coverageAvailable} />
      <UvWireframe layout={layout} zoom={zoom} onZoomChange={onZoomChange} />
      {warnings.length > 0 && (
        <div className="uv-tab__warnings">
          <p className="uv-tab__headline" id={warningsId}>UV warnings</p>
          <ul aria-labelledby={warningsId}>
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      <Button disabled={onReunwrap === undefined} onClick={() => setConfirming(true)}>Re-unwrap</Button>
      <ConfirmReunwrapDialog
        open={confirming}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onReunwrap?.();
        }}
      />
    </div>
  );
}
