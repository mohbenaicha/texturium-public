// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/AppShell';
import { LeftPanel } from '../../src/app/LeftPanel';
import { RightPanel } from '../../src/app/RightPanel';
import { RouteSwitch } from '../../src/app/RouteSwitch';
import { StatusBar } from '../../src/app/StatusBar';
import { TopBar } from '../../src/app/TopBar';

afterEach(cleanup);

describe('top bar', () => {
  const topBar = (overrides: Partial<Parameters<typeof TopBar>[0]> = {}) =>
    render(
      <TopBar
        shadingMode="lit"
        onShadingModeChange={() => undefined}
        onResetView={() => undefined}
        onOpenProject={() => undefined}
        onOpenSettings={() => undefined}
        settingsDisabledReason={null}
        onExportProject={() => undefined}
        exporting={false}
        exportDisabledReason={null}
        {...overrides}
      />,
    );

  it('R4 shows the app name on the left, the five shading modes in the middle, and Reset view and Open project on the right', () => {
    topBar();
    const bar = screen.getByTestId('top-bar');
    expect(within(bar).getByText('Texture Lab')).toBeTruthy();
    const labels = within(screen.getByRole('radiogroup', { name: 'Shading mode' }))
      .getAllByRole('radio')
      .map((radio) => radio.textContent);
    expect(labels).toEqual(['Shaded', 'Albedo', 'Normal', 'Rough', 'Metal']);
    expect(within(bar).getByRole('button', { name: 'Reset view' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: 'Open project' })).toBeTruthy();
    const order = [...bar.children].map((child) => child.getAttribute('data-region'));
    expect(order).toEqual(['name', 'shading', 'actions']);
  });

  it('R4 the current shading mode is checked and choosing another reports it', async () => {
    const onShadingModeChange = vi.fn();
    topBar({ shadingMode: 'albedo', onShadingModeChange });
    expect(screen.getByRole('radio', { name: 'Albedo' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('radio', { name: 'Metal' }));
    expect(onShadingModeChange).toHaveBeenCalledWith('metal');
  });

  it('R4 Reset view and Open project report their clicks', async () => {
    const onResetView = vi.fn();
    const onOpenProject = vi.fn();
    topBar({ onResetView, onOpenProject });
    await userEvent.click(screen.getByRole('button', { name: 'Reset view' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open project' }));
    expect(onResetView).toHaveBeenCalledTimes(1);
    expect(onOpenProject).toHaveBeenCalledTimes(1);
  });
});

describe('left panel', () => {
  const content = { textures: <p>textures body</p>, uv: <p>uv body</p>, projections: <p>projections body</p> };

  it('R5 shows the tabs Textures, UV and Projections in that order', () => {
    render(<LeftPanel tab="textures" onTabChange={() => undefined} content={content} />);
    const tabs = within(screen.getByRole('tablist', { name: 'Left panel' }))
      .getAllByRole('tab')
      .map((tab) => tab.textContent);
    expect(tabs).toEqual(['Textures', 'UV', 'Projections']);
  });

  it('R5 only the chosen tab body is shown, and choosing a tab reports it', async () => {
    const onTabChange = vi.fn();
    render(<LeftPanel tab="uv" onTabChange={onTabChange} content={content} />);
    expect(screen.getByRole('tab', { name: 'UV' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('uv body')).toBeTruthy();
    expect(screen.queryByText('textures body')).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: 'Projections' }));
    expect(onTabChange).toHaveBeenCalledWith('projections');
  });
});

describe('right panel', () => {
  it('R9 hosts what it is given (the Generate panel)', () => {
    render(
      <RightPanel>
        <p>generate panel</p>
      </RightPanel>,
    );
    expect(within(screen.getByTestId('right-panel')).getByText('generate panel')).toBeTruthy();
  });
});

describe('status bar', () => {
  it('R10 shows the triangle and vertex counts, the UV status and the debug label', () => {
    render(<StatusBar triangleCount={12345} vertexCount={6789} uvStatus="file" debugLabel="Debug projection: layer 2" />);
    const bar = screen.getByTestId('status-bar');
    expect(within(bar).getByText('Triangles 12,345')).toBeTruthy();
    expect(within(bar).getByText('Vertices 6,789')).toBeTruthy();
    expect(within(bar).getByText('UV: from file')).toBeTruthy();
    expect(within(bar).getByText('Debug projection: layer 2')).toBeTruthy();
  });

  it('R10 names the three UV states', () => {
    const { rerender } = render(<StatusBar triangleCount={1} vertexCount={1} uvStatus="generated" debugLabel={null} />);
    expect(screen.getByText('UV: generated')).toBeTruthy();
    rerender(<StatusBar triangleCount={1} vertexCount={1} uvStatus="none" debugLabel={null} />);
    expect(screen.getByText('UV: none')).toBeTruthy();
  });

  it('R10 with no model there are no counts, and with no debug projection there is no debug label', () => {
    render(<StatusBar triangleCount={null} vertexCount={null} uvStatus="none" debugLabel={null} />);
    expect(screen.getByText('No model')).toBeTruthy();
    expect(screen.queryByText(/Triangles/)).toBeNull();
    expect(screen.queryByTestId('status-debug')).toBeNull();
  });
});

describe('app shell', () => {
  it('R4 R5 R9 R10 the shell has a region for the top bar, the left panel, the viewport, the right panel and the status bar', () => {
    render(<AppShell topBar={<div>top</div>} left={<div>left</div>} right={<div>right</div>} status={<div>status</div>} viewport={<div>viewport</div>} />);
    const shell = screen.getByTestId('app-shell');
    for (const [region, text] of [
      ['shell-top', 'top'],
      ['shell-left', 'left'],
      ['shell-viewport', 'viewport'],
      ['shell-right', 'right'],
      ['shell-status', 'status'],
    ] as const) {
      expect(within(within(shell).getByTestId(region)).getByText(text)).toBeTruthy();
    }
  });
});

describe('route views', () => {
  const views = {
    list: <p>project list</p>,
    project: (id: string) => <p>project {id}</p>,
    settings: (section: string) => <p>settings {section}</p>,
  };

  it('projects R5 the list route shows the list view', () => {
    render(<RouteSwitch route={{ view: 'list' }} views={views} />);
    expect(screen.getByText('project list')).toBeTruthy();
  });

  it('projects R5 a project route shows the project view with its id', () => {
    render(<RouteSwitch route={{ view: 'project', id: 'id-7' }} views={views} />);
    expect(screen.getByText('project id-7')).toBeTruthy();
    expect(screen.queryByText('project list')).toBeNull();
  });

  it('projects R5 a settings route shows the settings view with its section', () => {
    render(<RouteSwitch route={{ view: 'settings', section: 'storage' }} views={views} />);
    expect(screen.getByText('settings storage')).toBeTruthy();
  });
});
