import { useEffect, useRef, useState } from 'react';
import type { Vector3 } from 'three';
import type { UserCameraRecord } from '../../generation';
import { Button } from '../../ui-kit';
import type { Viewport } from '../../viewport';
import { computeGuideSide, readPlacedCamera } from './readPlacedCamera';
import './CameraPlacement.css';

export interface CameraPlacementProps {
  viewport: { cameraRig: Viewport['cameraRig']; setProjection: Viewport['setProjection']; handle: { canvasElement: HTMLCanvasElement } };
  bounds: { center: Vector3; radius: number }; // the engine's, of the model
  refuse: (camera: UserCameraRecord) => string | null; // why this camera cannot be taken, or null (R25)
  onDone: (camera: UserCameraRecord | null) => void; // null: cancelled
}

const GUIDE_WIDTH = `${computeGuideSide(100, 100)}cqmin`; // the same share of this element's smaller side as readPlacedCamera takes of the viewport's

/** custom-cameras R17, R25: the square guide and its bar over the viewport. While mounted the viewport is orthographic; unmounting restores its projection. */
export function CameraPlacement({ viewport, bounds, refuse, onDone }: CameraPlacementProps): React.JSX.Element {
  const [reason, setReason] = useState<string | null>(null);

  useEffect(() => {
    const previous = viewport.cameraRig.projection;
    viewport.setProjection('orthographic');
    return () => viewport.setProjection(previous);
  }, [viewport]);

  const confirm = (): void => {
    const { cameraRig, handle } = viewport;
    if (cameraRig.projection !== 'orthographic') return viewport.setProjection('orthographic'); // the person switched: what the guide showed was not orthographic
    cameraRig.orthographic.updateMatrixWorld();
    const camera = readPlacedCamera({ camera: cameraRig.orthographic, target: cameraRig.target, widthPx: handle.canvasElement.clientWidth, heightPx: handle.canvasElement.clientHeight }, bounds);
    const refused = refuse(camera);
    if (refused === null) onDone(camera);
    else setReason(refused);
  };

  const cancel = useRef<HTMLSpanElement>(null);
  const latest = useRef({ confirm, onDone });
  latest.current = { confirm, onDone };
  useEffect(() => {
    const pressed = new Set<string>(); // the keys whose press began here
    // On the way down, so that nothing else (a focused button, a dialog's Escape) acts on these two keys.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) pressed.add(event.key);
    };
    // They act on release, so a held key cannot go on to act on what comes back after placement.
    const onKeyUp = (event: KeyboardEvent): void => {
      if (!pressed.delete(event.key)) return;
      if (event.key === 'Enter' && !cancel.current?.contains(event.target as Node)) latest.current.confirm();
      else latest.current.onDone(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);

  return (
    <div className="camera-placement" role="region" aria-label="Camera placement">
      <div className="camera-placement__guide" data-testid="camera-guide" style={{ width: GUIDE_WIDTH }} />
      <div className="camera-placement__bar">
        <span>Enter to confirm, Esc to cancel</span>
        <span className="camera-placement__reason" role="status">{reason}</span>
        <span ref={cancel}>
          <Button variant="ghost" onClick={() => onDone(null)}>Cancel</Button>
        </span>
        <Button variant="primary" onClick={confirm}>Confirm</Button>
      </div>
    </div>
  );
}
