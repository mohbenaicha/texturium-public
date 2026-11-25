import { useRef } from 'react';
import { SEAM_FLATTEN_MAX, SEAM_RADIUS_MAX, SEAM_RADIUS_STEP, SLOPE_DEG_MAX, SLOPE_DEG_MIN, isSameParams } from '../../normalRecipe/reauthorParams';
import { Button, CommitSlider, useDismiss } from '../../ui-kit';
import type { NormalReauthorSession } from './NormalReauthorSession';
import type { ReauthorState } from './reauthorTypes';
import './NormalToolbar.css';

interface NormalToolbarProps {
  state: ReauthorState;
  message: string | null;
  session: Pick<NormalReauthorSession, 'release' | 'reset' | 'close'>;
}

/**
 * normal-reauthor R3, R4, R11, R15: the floating toolbar of an open normal map, where the projection tools are: the three sliders, the failure message, Reset to the saved values and Close.
 * A slider's value goes to the session when the person lets go of it. Escape closes the panel unless a viewer opened above it (it takes the Escape first, as the topmost layer).
 */
export function NormalToolbar({ state, message, session }: NormalToolbarProps): React.JSX.Element {
  const region = useRef<HTMLDivElement>(null);
  useDismiss(true, region, () => void session.close(), false);

  const ready = state.phase === 'open' && state.closing === 'none'; // T26: nothing is edited while the panel closes or saves for an export
  return (
    <div className="normal-toolbar" role="toolbar" aria-label="Normal map tools" ref={region}>
      <div className="normal-toolbar__sliders">
        <CommitSlider
          layout="row"
          label="Slope strength"
          hint="How steep the surface looks: more makes the relief stronger, less makes it flatter."
          value={state.draft.slopeDeg}
          range={{ min: SLOPE_DEG_MIN, max: SLOPE_DEG_MAX, step: 1, format: (value) => `${value}°` }}
          disabled={!ready}
          onCommit={(slopeDeg) => session.release({ slopeDeg })}
        />
        <CommitSlider
          layout="row"
          label="Seam blend"
          hint="How far from a seam the relief fades out, in texels of a 1024 picture."
          value={state.draft.seamRadius}
          range={{ min: 0, max: SEAM_RADIUS_MAX, step: SEAM_RADIUS_STEP, format: (value) => value.toFixed(1) }}
          disabled={!ready}
          onCommit={(seamRadius) => session.release({ seamRadius })}
        />
        <CommitSlider
          layout="row"
          label="Seam flatten"
          hint="How much the relief is flattened at a seam: 100 % makes the two sides meet flat."
          value={state.draft.seamFlatten}
          range={{ min: 0, max: SEAM_FLATTEN_MAX, step: 1, format: (value) => `${value} %` }}
          disabled={!ready}
          onCommit={(seamFlatten) => session.release({ seamFlatten })}
        />
      </div>
      {message !== null && <p role="alert" className="normal-toolbar__message">{message}</p>}
      <div className="normal-toolbar__actions">
        <Button disabled={!ready || (isSameParams(state.draft, state.saved) && isSameParams(state.applied, state.saved))} onClick={() => session.reset()}>
          Reset
        </Button>
        <Button variant="primary" onClick={() => void session.close()}>
          Close
        </Button>
      </div>
    </div>
  );
}
