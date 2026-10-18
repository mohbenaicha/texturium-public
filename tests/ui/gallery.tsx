import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, Dialog, Icon, IconButton, Popover, SegmentedControl, Select, Slider, Spinner, TextInput, Toggle } from '../../src/ui-kit';

// Every shared control in every state, on one page. Used by the Playwright style checks and to compare against ui-demo/ by eye.
const models = [
  { value: 'gemini-3-flash', label: 'gemini-3-flash' },
  { value: 'gpt-5-mini', label: 'gpt-5-mini' },
];

function Section({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', padding: 'var(--space-4)', background: 'var(--bg-panel)' }}>
      <h3 style={{ margin: 0, color: 'var(--text-hint)', fontWeight: 500 }}>{title}</h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-end' }}>{children}</div>
    </section>
  );
}

function Gallery(): React.JSX.Element {
  const [view, setView] = useState<'perspective' | 'orthographic'>('perspective');
  const [strength, setStrength] = useState(0.6);
  const [switchOn, setSwitchOn] = useState(false);
  const [model, setModel] = useState('gemini-3-flash');
  const [text, setText] = useState('');
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pressed, setPressed] = useState(false);

  return (
    <main style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', padding: 'var(--space-5)', maxWidth: 760 }}>
      <Section title="Buttons">
        <Button>Secondary</Button>
        <Button variant="primary">Primary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button disabled>Disabled</Button>
        <Button variant="primary" loading>Generating</Button>
        <IconButton label="Open project" icon={<Icon name="open-project" />} onClick={() => undefined} />
        <IconButton label="Camera" icon={<Icon name="perspective" />} onClick={() => undefined} />
        <IconButton label="Settings" icon={<Icon name="gear" />} pressed={pressed} onClick={() => setPressed(!pressed)} />
        <IconButton label="Close" icon={<Icon name="close" />} disabled onClick={() => undefined} />
        <Spinner label="Working" />
      </Section>
      <Section title="Segmented control">
        <SegmentedControl
          label="Camera"
          options={[{ value: 'perspective', label: 'Perspective' }, { value: 'orthographic', label: 'Orthographic' }]}
          value={view}
          onChange={setView}
        />
        <SegmentedControl label="Locked" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} value="a" onChange={() => undefined} disabled />
      </Section>
      <Section title="Fields">
        <Slider label="Strength" value={strength} min={0} max={1} step={0.01} onChange={setStrength} format={(value) => `${Math.round(value * 100)}%`} />
        <Slider label="Strength (disabled)" value={0.3} min={0} max={1} step={0.01} onChange={() => undefined} disabled />
        <Toggle label="Switch off" checked={switchOn} onChange={setSwitchOn} />
        <Toggle label="Switch on" checked onChange={() => undefined} />
        <Toggle label="Switch disabled" checked={false} onChange={() => undefined} disabled hint="Not available here" />
        <TextInput label="Name" value={text} onChange={setText} placeholder="Untitled" hint="Shown in the project list" />
        <TextInput label="Password" value="short" onChange={() => undefined} type="password" error="Too short" />
        <TextInput label="Read only" value="fixed" onChange={() => undefined} readOnly />
        <TextInput label="Disabled" value="off" onChange={() => undefined} disabled />
        <Select label="Prompt enhancer model" options={models} value={model} onChange={setModel} />
        <Select label="No models" options={[]} value="" onChange={() => undefined} emptyText="No models found" />
        <Select label="Failing select" options={models} value="gpt-5-mini" onChange={() => undefined} error="Pick a model" />
      </Section>
      <Section title="Overlays">
        <Popover open={popoverOpen} onClose={() => setPopoverOpen(false)} label="Viewport settings" trigger={<IconButton label="Viewport settings" icon={<Icon name="gear" />} onClick={() => setPopoverOpen(!popoverOpen)} />}>
          <Slider label="Exposure" value={0.5} min={0} max={1} step={0.01} onChange={() => undefined} />
        </Popover>
        <Button onClick={() => setDialogOpen(true)}>Open dialog</Button>
      </Section>
      <Dialog
        open={dialogOpen}
        title="Unlock keys"
        onClose={() => setDialogOpen(false)}
        actions={
          <>
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => setDialogOpen(false)}>Unlock</Button>
          </>
        }
      >
        Enter your password to use the saved keys.
      </Dialog>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Gallery />);
