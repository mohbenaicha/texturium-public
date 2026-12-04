import { Button, Dialog } from '../../ui-kit';
import type { PackageProgress } from '../../modelPackage/downloadModelFiles';
import type { UpscaleProgress } from '../upscaleSetImages';
import './upscaleDialog.css';

export type UpscaleDialogState =
  | { phase: 'asking'; bytes: number }
  | { phase: 'downloading'; progress: PackageProgress }
  | { phase: 'download-failed' }
  | { phase: 'upscaling'; progress: UpscaleProgress | null }
  | { phase: 'failed'; message: string };

interface UpscaleDialogProps {
  state: UpscaleDialogState | null;
  onDownload: () => void;
  onCancel: () => void; // the question, the download, the work and the offer after a failure
  onBakePlain: () => void;
}

const megabytes = (bytes: number): string => (bytes / 1e6).toFixed(1);

/** Upscale R4, R8, R9: the question before the download, the two progress views and what is offered after a failure. */
export function UpscaleDialog({ state, onDownload, onCancel, onBakePlain }: UpscaleDialogProps): React.JSX.Element | null {
  if (state === null) return null;
  const cancel = <Button variant="ghost" onClick={onCancel}>Cancel</Button>;
  if (state.phase === 'asking') {
    return (
      <Dialog open title="Download the upscaling model?" onClose={onCancel} closeOnOutsideClick={false} actions={<>{cancel}<Button variant="primary" onClick={onDownload}>Download</Button></>}>
        <p>Upscaling 2x needs {megabytes(state.bytes)} MB of files, from Hugging Face and jsDelivr. They are downloaded once and kept on this device.</p>
      </Dialog>
    );
  }
  if (state.phase === 'downloading') {
    const { loaded, total } = state.progress;
    return (
      <Dialog open title="Downloading the upscaling model" onClose={onCancel} closeOnOutsideClick={false} actions={cancel}>
        <div className="upscale-dialog__progress" role="status">
          <progress value={loaded} max={total} aria-label="Download progress" />
          <span>{megabytes(loaded)} of {megabytes(total)} MB</span>
        </div>
      </Dialog>
    );
  }
  if (state.phase === 'download-failed') {
    return (
      <Dialog open title="Upscaling model" onClose={onCancel} actions={<Button variant="primary" onClick={onCancel}>Close</Button>}>
        <p>The upscaling model could not be downloaded.</p>
      </Dialog>
    );
  }
  if (state.phase === 'upscaling') {
    return (
      <Dialog open title="Upscaling images" onClose={onCancel} closeOnOutsideClick={false} actions={cancel}>
        <div className="upscale-dialog__progress" role="status">
          <progress value={state.progress?.fraction ?? 0} max={1} aria-label="Upscaling progress" />
          <span>{state.progress === null ? 'Loading the model' : `Image ${state.progress.image} of ${state.progress.count}`}</span>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog open title="Upscaling failed" onClose={onCancel} closeOnOutsideClick={false} actions={<>{cancel}<Button variant="primary" onClick={onBakePlain}>Bake without upscaling</Button></>}>
      <p>{state.message}</p>
    </Dialog>
  );
}
