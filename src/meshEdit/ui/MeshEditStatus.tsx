import { useStore, type StoreApi } from 'zustand';
import { describeTransformHint } from '../model/transformHint';
import type { MeshEditState } from '../meshEditStore';

const DEFAULT_HINT = 'Click or drag to select · Ctrl+click hides · G, S, R move, scale, rotate · Esc applies and closes';

// R15: the hint line with the operation and the keys, and the last merge report or refusal (R19, R21).
export function MeshEditStatus({ store }: { store: StoreApi<MeshEditState> }): React.JSX.Element {
  const transform = useStore(store, (state) => state.transform);
  const notice = useStore(store, (state) => state.notice);
  return (
    <div className="mesh-status">
      {notice !== null && (
        <div className="mesh-status__line" data-kind={notice.kind} role="status">
          {notice.text}
        </div>
      )}
      <div className="mesh-status__line" data-testid="mesh-edit-hint">
        {describeTransformHint(transform) ?? DEFAULT_HINT}
      </div>
    </div>
  );
}
