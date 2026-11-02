// A page that shows the Generate panel at the right panel's width, so the gear beside Generate can be looked at without a model or a GPU.
import { createRoot } from 'react-dom/client';
import '../../src/ui-kit';
import { createGenerateStore } from '../../src/generation/generateStore';
import { createRunLogStore } from '../../src/generation/runLogStore';
import { GeneratePanel } from '../../src/generation/ui/GeneratePanel';

const store = createGenerateStore();

createRoot(document.getElementById('root')!).render(
  <div style={{ width: 340, background: 'var(--bg-panel)' }}>
    <GeneratePanel
      projectId="harness"
      store={store}
      logStore={createRunLogStore()}
      onGenerate={() => undefined}
      onGenerateUv={() => undefined}
      onCancel={() => undefined}
      onRetry={() => undefined}
      onPreviewAtlas={async () => ({ ok: false, error: 'Harness only.' })}
      onSetUpCustom={() => undefined}
    />
  </div>,
);
