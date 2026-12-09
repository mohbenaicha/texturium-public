import { useEffect, useRef, useState } from 'react';
import type { Vector3 } from 'three';
import type { UserCameraRecord } from '../../generation';
import { Button } from '../../ui-kit';
import type { Viewport } from '../../viewport';
import { computeGuideSide, readPlacedCamera } from './readPlacedCamera';
import { TakenSnapshotStrip, type SnapshotPicture, type TakenSnapshot } from './TakenSnapshotStrip';
import './CameraPlacement.css';

export interface CameraPlacementProps {
  viewport: { cameraRig: Viewport['cameraRig']; setProjection: Viewport['setProjection']; handle: { canvasElement: HTMLCanvasElement } };
  bounds: { center: Vector3; radius: number }; // the engine's, of the model
  refuse: (camera: UserCameraRecord) => string | null; // why this camera cannot be taken, or null (R25)
  room: number; // how many cameras may still be added (R28)
  picture?: (camera: UserCameraRecord) => Promise<SnapshotPicture | null>; // what a taken camera sees; its slot stays empty without it
  onDone: (cameras: UserCameraRecord[]) => void; // none: cancelled
}

const GUIDE_WIDTH = `${computeGuideSide(100, 100)}cqmin`; // the same share of this element's smaller side as readPlacedCamera takes of the viewport's

const TEXT_FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const ENTER_PRESSES = '.camera-placement__cancel button, .camera-placement__taken button'; // elsewhere Enter confirms

/** custom-cameras R28: what an event asks of placement, or null when the key is not placement's. */
function readPlacementKey(event: KeyboardEvent): 'add' | 'confirm' | 'cancel' | null {
  if (event.key === 'Escape') return 'cancel';
  if (event.target instanceof Element && event.target.matches(TEXT_FIELD)) return null;
  if (event.key === 'Enter') return 'confirm';
  return event.key.toLowerCase() === 'a' && !event.ctrlKey && !event.metaKey && !event.altKey ? 'add' : null;
}

/** custom-cameras R17, R25, R28: the square guide and its bar over the viewport, collecting snapshots until Confirm or Cancel. While mounted the viewport is orthographic; unmounting restores its projection. */
export function CameraPlacement({ viewport, bounds, refuse, room, picture, onDone }: CameraPlacementProps): React.JSX.Element {
  const [reason, setReason] = useState<string | null>(null);
  const [taken, setTaken] = useState<TakenSnapshot[]>([]);
  const nextKey = useRef(0);
  const full = taken.length >= room;

  useEffect(() => {
    const previous = viewport.cameraRig.projection;
    viewport.setProjection('orthographic');
    return () => viewport.setProjection(previous);
  }, [viewport]);

  const add = (): void => {
    if (full) return;
    const { cameraRig, handle } = viewport;
    if (cameraRig.projection !== 'orthographic') return viewport.setProjection('orthographic'); // the person switched: what the guide showed was not orthographic
    cameraRig.orthographic.updateMatrixWorld();
    const camera = readPlacedCamera({ camera: cameraRig.orthographic, target: cameraRig.target, widthPx: handle.canvasElement.clientWidth, heightPx: handle.canvasElement.clientHeight }, bounds);
    const refused = refuse(camera);
    setReason(refused);
    if (refused !== null) return;
    const key = nextKey.current++;
    setTaken((current) => [...current, { key, camera, picture: null }]);
    void picture?.(camera).then((drawn) => setTaken((current) => current.map((snapshot) => (snapshot.key === key ? { ...snapshot, picture: drawn } : snapshot))));
  };

  const confirmAll = (): void => {
    if (taken.length > 0) onDone(taken.map((snapshot) => snapshot.camera));
  };

  const region = useRef<HTMLDivElement>(null);
  const latest = useRef({ add, confirmAll, onDone });
  latest.current = { add, confirmAll, onDone };
  useEffect(() => {
    const pressed = new Set<string>(); // what the keys whose press began here ask for
    // On the way down, so that nothing else (a focused button, a dialog's Escape, the app's A) acts on these keys.
    const onKeyDown = (event: KeyboardEvent): void => {
      const asked = readPlacementKey(event);
      if (asked === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) pressed.add(asked);
    };
    // They act on release, so a held key cannot go on to act on what comes back after placement.
    const onKeyUp = (event: KeyboardEvent): void => {
      const asked = readPlacementKey(event);
      if (asked === null || !pressed.delete(asked)) return;
      if (asked === 'cancel') return latest.current.onDone([]);
      if (asked === 'add') return latest.current.add();
      const focused = event.target instanceof Element ? event.target.closest('button') : null;
      if (focused !== null && focused.matches(ENTER_PRESSES) && region.current?.contains(focused)) focused.click();
      else latest.current.confirmAll();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);

  return (
    <div className="camera-placement" role="region" aria-label="Camera placement" ref={region}>
      <div className="camera-placement__guide" data-testid="camera-guide" data-tutorial="camera-guide" style={{ width: GUIDE_WIDTH }} />
      <div className="camera-placement__dock">
        <div className="camera-placement__bar">
          <TakenSnapshotStrip taken={taken} onRemove={(key) => setTaken((current) => current.filter((snapshot) => snapshot.key !== key))} />
          <div className="camera-placement__actions" data-tutorial="camera-actions">
            {full && <span>Six cameras at most</span>}
            <span className="camera-placement__reason" role="status">{reason}</span>
            <span className="camera-placement__cancel">
              <Button variant="ghost" onClick={() => onDone([])}>Cancel</Button>
            </span>
            <Button disabled={full} onClick={add}>Add</Button>
            <Button variant="primary" disabled={taken.length === 0} onClick={confirmAll}>Confirm</Button>
          </div>
        </div>
        <p className="camera-placement__hint">Adjust the angle, then press A to add it to the list. Enter confirms and adds them all to the setup; Esc cancels and discards them.</p>
      </div>
    </div>
  );
}
