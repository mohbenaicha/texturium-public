import { useEffect, useRef, useState } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { Button, ConfirmDialog, Dialog } from '../../ui-kit';
import type { MeshEditState } from '../meshEditStore';
import type { RunningMeshEdit } from '../view/startMeshEdit';
import { MeshEditStatus } from './MeshEditStatus';
import { MeshEditToolbar } from './MeshEditToolbar';
import { SelectionShapeOverlay } from './SelectionShapeOverlay';

interface MeshEditViewProps {
  edit: RunningMeshEdit;
  store: StoreApi<MeshEditState>;
  canRestore: boolean;
  working: boolean; // Apply or Restore original is running
  onApply: () => Promise<boolean>;
  onCancel: () => void;
  onRestore: () => Promise<boolean>;
  leavePrompt: boolean; // R4: the route guard asks Apply / Discard / Stay
  onLeaveChoice: (choice: 'apply' | 'discard' | 'stay') => void;
}

type Asking = 'cancel' | 'restore' | null;

/** The mode's pieces over the viewport: toolbar, hint, rubber band and the questions of Cancel, Restore original and leaving; Esc applies at once (spec mesh/edit R3, R4, R9, R26, R27). */
export function MeshEditView({ edit, store, canRestore, working, onApply, onCancel, onRestore, leavePrompt, onLeaveChoice }: MeshEditViewProps): React.JSX.Element {
  const [asking, setAsking] = useState<Asking>(null);
  const hasChanges = useStore(store, (state) => state.hasChanges);

  // R9: Esc in the viewport applies and closes at once; a request made while a question or Apply is already open is dropped.
  const exitRequests = useStore(store, (state) => state.exitRequests);
  const answered = useRef(exitRequests);
  useEffect(() => {
    if (exitRequests > answered.current && asking === null && !working) void onApply();
    answered.current = exitRequests;
  }, [exitRequests]); // only a new request counts, not a change of what onApply closes over
  const askCancel = (): void => {
    if (hasChanges) setAsking('cancel');
    else onCancel();
  };
  const confirmed = async (run: () => Promise<boolean> | void): Promise<void> => {
    await run();
    setAsking(null);
  };

  return (
    <>
      {working && <div className="mesh-edit-blocker" data-testid="mesh-edit-blocker" />}
      <SelectionShapeOverlay store={store} />
      <div className="mesh-bottom">
        <MeshEditStatus store={store} />
        <MeshEditToolbar edit={edit} store={store} canRestore={canRestore} busy={working} onCancel={askCancel} onRestore={() => setAsking('restore')} />
      </div>
      <ConfirmDialog open={asking === 'cancel'} title="Discard the edits?" confirmLabel="Discard" busy={false} onConfirm={() => void confirmed(onCancel)} onCancel={() => setAsking(null)}>
        <p>Everything you changed since you opened the editor is lost.</p>
      </ConfirmDialog>
      <ConfirmDialog open={asking === 'restore'} title="Restore the original model?" confirmLabel="Restore" busy={working} onConfirm={() => void confirmed(onRestore)} onCancel={() => setAsking(null)}>
        <p>The edited model is deleted and the model you started with comes back. Edits not yet applied are lost.</p>
      </ConfirmDialog>
      <Dialog
        open={leavePrompt}
        title="Apply the edits before leaving?"
        onClose={() => onLeaveChoice('stay')}
        actions={
          <>
            <Button variant="ghost" onClick={() => onLeaveChoice('stay')}>
              Stay
            </Button>
            <Button variant="danger" onClick={() => onLeaveChoice('discard')}>
              Discard
            </Button>
            <Button variant="primary" onClick={() => onLeaveChoice('apply')}>
              Apply
            </Button>
          </>
        }
      >
        <p>You have mesh edits that are not applied.</p>
      </Dialog>
    </>
  );
}
