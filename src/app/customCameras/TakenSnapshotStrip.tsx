import { CameraThumb, type UserCameraRecord } from '../../generation';
import type { SnapshotTrim } from '../../generation';
import { Icon, IconButton } from '../../ui-kit';

export interface SnapshotPicture {
  blob: Blob;
  trim: SnapshotTrim;
}

export interface TakenSnapshot {
  key: number; // stays with the snapshot when an earlier one is removed
  camera: UserCameraRecord;
  picture: SnapshotPicture | null; // null while it is drawn, or when it could not be
}

/** custom-cameras R28: the snapshots taken in this placement, each with its remove mark. Nothing while there are none. */
export function TakenSnapshotStrip({ taken, onRemove }: { taken: readonly TakenSnapshot[]; onRemove: (key: number) => void }): React.JSX.Element | null {
  if (taken.length === 0) return null;
  return (
    <ul className="camera-placement__taken" aria-label="Snapshots taken">
      {taken.map((snapshot, index) => (
        <li key={snapshot.key}>
          <CameraThumb blob={snapshot.picture?.blob ?? null} trim={snapshot.picture?.trim ?? null} />
          <IconButton compact label={`Remove snapshot ${index + 1}`} icon={<Icon name="close" size={10} />} onClick={() => onRemove(snapshot.key)} />
        </li>
      ))}
    </ul>
  );
}
