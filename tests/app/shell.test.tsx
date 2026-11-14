// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEFT_TAB_OPTIONS } from '../../src/app/leftTabs';
import { openTooltipTextOf } from '../support/tooltipDescription';
import { ProjectTopBar as TopBar } from '../../src/app/ProjectTopBar';
import { AppShell, LeftPanel as ShellLeftPanel, RightPanel, RouteSwitch, type PanelWidths } from '../../src/shell';
import type { LeftTab } from '../../src/app/shellStore';

const LeftPanel = (props: { tab: LeftTab; onTabChange: (tab: LeftTab) => void; content: Record<LeftTab, React.ReactNode> }): React.JSX.Element => <ShellLeftPanel label="Left panel" tabs={LEFT_TAB_OPTIONS} {...props} />;

afterEach(cleanup);

function fakePanels(widths: PanelWidths = { left: 296, right: 288 }) {
  return { widths, resize: vi.fn(), commit: vi.fn(), reset: vi.fn(), limits: () => ({ min: 220, max: 560 }) };
}

describe('top bar', () => {
  const topBar = (overrides: Partial<Parameters<typeof TopBar>[0]> = {}) =>
    render(
      <TopBar
        projectName="Helmet"
        onOpenProjects={() => undefined}
        onOpenSettings={() => undefined}
        settingsDisabledReason={null}
        onExportProject={() => undefined}
        exporting={false}
        exportDisabledReason={null}
        onDownloadModel={() => undefined}
        downloadingModel={false}
        downloadModelDisabledReason={null}
        {...overrides}
      />,
    );

  it('R4 the project name is on the left and the icon actions in the middle; the shading modes and Reset view are not here', () => {
    topBar();
    const bar = screen.getByTestId('top-bar');
    const order = [...bar.children].filter((child) => child.hasAttribute('data-region')).map((child) => child.getAttribute('data-region'));
    expect(order).toEqual(['name', 'actions']);
    const actions = bar.querySelector('[data-region="actions"]') as HTMLElement;
    expect(within(actions).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Projects', 'Export project', 'Download model', 'Settings']);
    expect(within(actions).getAllByRole('button').every((button) => button.textContent === '')).toBe(true); // icons only
    expect(bar.querySelector('[data-region="name"]')?.textContent).toBe('Helmet');
    expect(within(bar).queryByRole('radiogroup')).toBeNull();
    expect(within(bar).queryByRole('button', { name: 'Reset view' })).toBeNull();
  });

  it('R4 with no project name yet the left shows the app name', () => {
    topBar({ projectName: null });
    expect(screen.getByTestId('top-bar').querySelector('[data-region="name"]')?.textContent).toBe('Texturium');
  });

  it('R4 a long project name keeps its full text as the tooltip', () => {
    topBar({ projectName: 'A very long project name indeed' });
    const name = screen.getByTestId('top-bar').querySelector('[data-region="name"]') as HTMLElement;
    expect(name.getAttribute('title')).toBeNull();
    expect(openTooltipTextOf(name)).toBe('A very long project name indeed. The project you have open.');
  });

  it('R4 Projects reports its click', async () => {
    const onOpenProjects = vi.fn();
    topBar({ onOpenProjects });
    await userEvent.click(screen.getByRole('button', { name: 'Projects' }));
    expect(onOpenProjects).toHaveBeenCalledTimes(1);
  });
});

describe('page title', () => {
  it('R4 the page title is Texturium', () => {
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    expect(html).toMatch(/<title>Texturium<\/title>/);
  });
});

describe('left panel', () => {
  const content = { textures: <p>textures body</p>, uv: <p>uv body</p>, projections: <p>projections body</p> };

  it('R5 shows the tabs Materials, UV and Projections in that order', () => {
    render(<LeftPanel tab="textures" onTabChange={() => undefined} content={content} />);
    const tabs = within(screen.getByRole('tablist', { name: 'Left panel' }))
      .getAllByRole('tab')
      .map((tab) => tab.textContent);
    expect(tabs).toEqual(['Materials', 'UV', 'Projections']);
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

describe('app shell', () => {
  it('R4 R5 R9 R10 the shell has a region for the top bar, the left panel, the viewport and the right panel, and none for a status bar', () => {
    render(<AppShell topBar={<div>top</div>} left={<div>left</div>} right={<div>right</div>} viewport={<div>viewport</div>} panels={fakePanels()} />);
    const shell = screen.getByTestId('app-shell');
    for (const [region, text] of [
      ['shell-top', 'top'],
      ['shell-left', 'left'],
      ['shell-viewport', 'viewport'],
      ['shell-right', 'right'],
    ] as const) {
      expect(within(within(shell).getByTestId(region)).getByText(text)).toBeTruthy();
    }
    expect(within(shell).queryByTestId('shell-status')).toBeNull();
  });

  it('viewport-layout R25 the panel widths set the columns, and each side panel has a gutter that drives the resize', () => {
    const panels = fakePanels({ left: 340, right: 310 });
    render(<AppShell topBar={<div>top</div>} left={<div>left</div>} right={<div>right</div>} viewport={<div>viewport</div>} panels={panels} />);
    const shell = screen.getByTestId('app-shell');
    expect(shell.style.getPropertyValue('--panel-left')).toBe('340px');
    expect(shell.style.getPropertyValue('--panel-right')).toBe('310px');
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize left panel' }), { key: 'ArrowRight' });
    expect(panels.resize).toHaveBeenLastCalledWith('left', 356);
    expect(panels.commit).toHaveBeenCalledTimes(1);
    fireEvent.doubleClick(screen.getByRole('separator', { name: 'Resize right panel' }));
    expect(panels.reset).toHaveBeenLastCalledWith('right');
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
