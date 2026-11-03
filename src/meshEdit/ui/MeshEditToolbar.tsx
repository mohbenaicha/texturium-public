import { useStore, type StoreApi } from 'zustand';
import { Icon, IconButton, type IconName } from '../../ui-kit';
import type { MeshEditState } from '../meshEditStore';
import type { RunningMeshEdit } from '../view/startMeshEdit';
import { MergeByDistance } from './MergeByDistance';
import './MeshEditToolbar.css';

interface MeshEditToolbarProps {
  edit: Pick<RunningMeshEdit, 'session' | 'merge' | 'setTool' | 'setGizmo'>;
  store: StoreApi<MeshEditState>;
  canRestore: boolean; // the project holds an original model (R26)
  busy: boolean; // Apply or Restore original is running: nothing else may be used
  onCancel: () => void;
  onRestore: () => void;
}

const TOOLS = [
  { value: 'box', label: 'Box select', icon: 'select-box' },
  { value: 'lasso', label: 'Lasso select', icon: 'select-lasso' },
] as const satisfies readonly { value: MeshEditState['tool']; label: string; icon: IconName }[];
const GIZMOS = [
  { value: 'move', label: 'Move', icon: 'move' },
  { value: 'rotate', label: 'Rotate', icon: 'rotate' },
  { value: 'scale', label: 'Scale', icon: 'scale' },
] as const satisfies readonly { value: MeshEditState['gizmo']; label: string; icon: IconName }[];

const Divider = (): React.JSX.Element => <span className="mesh-toolbar__divider" role="separator" />;

// R3: the floating toolbar at the bottom centre of the viewport, icon buttons only. Esc applies (R9), so there is no Apply button.
export function MeshEditToolbar({ edit, store, canRestore, busy, onCancel, onRestore }: MeshEditToolbarProps): React.JSX.Element {
  const tool = useStore(store, (state) => state.tool);
  const gizmo = useStore(store, (state) => state.gizmo);
  const selected = useStore(store, (state) => state.selected);
  const canUndo = useStore(store, (state) => state.canUndo);
  const canRedo = useStore(store, (state) => state.canRedo);

  return (
    <div className="mesh-toolbar" role="toolbar" aria-label="Mesh edit tools">
      {TOOLS.map(({ value, label, icon }) => (
        <IconButton key={value} label={label} icon={<Icon name={icon} />} pressed={tool === value} disabled={busy} onClick={() => edit.setTool(value)} />
      ))}
      <Divider />
      {GIZMOS.map(({ value, label, icon }) => (
        <IconButton key={value} label={label} icon={<Icon name={icon} />} pressed={gizmo === value} disabled={busy} onClick={() => edit.setGizmo(value)} />
      ))}
      <Divider />
      <IconButton label="Hide" icon={<Icon name="eye-off" />} disabled={busy || selected === 0} onClick={() => edit.session.hide([...edit.session.selection()])} />
      <IconButton label="Show all" icon={<Icon name="eye" />} disabled={busy} onClick={() => edit.session.showAll()} />
      <MergeByDistance disabled={busy} onMerge={(distance) => edit.merge(distance)} />
      <Divider />
      <IconButton label="Undo" icon={<Icon name="undo" />} disabled={busy || !canUndo} onClick={() => edit.session.undo()} />
      <IconButton label="Redo" icon={<Icon name="redo" />} disabled={busy || !canRedo} onClick={() => edit.session.redo()} />
      <IconButton label="Restore original" icon={<Icon name="reset" />} disabled={busy || !canRestore} disabledReason="This model has not been edited." onClick={onRestore} />
      <Divider />
      <IconButton label="Cancel" icon={<Icon name="close" />} disabled={busy} onClick={onCancel} />
    </div>
  );
}
