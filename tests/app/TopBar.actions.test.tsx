// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectTopBar as TopBar } from '../../src/app/ProjectTopBar';
import { describeTooltipOf, openTooltipTextOf } from '../support/tooltipDescription';

afterEach(cleanup);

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

describe('TopBar actions', () => {
  it('settings R1 the Settings icon sits after Projects and opens Settings', () => {
    const onOpenSettings = vi.fn();
    topBar({ onOpenSettings });
    const names = screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
    expect(names.indexOf('Settings')).toBeGreaterThan(names.indexOf('Projects'));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it('viewport-layout R3 the Projects button draws the supplied projects icon, not the open-project one', () => {
    topBar();
    expect(screen.getByRole('button', { name: 'Projects' }).querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('projects-list');
  });

  it('settings R1 while a task runs Settings is disabled and its tooltip and description give the reason', () => {
    const onOpenSettings = vi.fn();
    topBar({ onOpenSettings, settingsDisabledReason: 'Wait for the current task to finish.' });
    const settings = screen.getByRole('button', { name: 'Settings' });
    expect((settings as HTMLButtonElement).disabled).toBe(true);
    expect(describeTooltipOf(settings)).toContain('Wait for the current task to finish.');
    expect(settings.getAttribute('aria-description')).toBe('Wait for the current task to finish.');
    fireEvent.click(settings);
    expect(onOpenSettings).not.toHaveBeenCalled();
  });

  it('projects R13 the Export project icon exports and is busy while exporting', () => {
    const onExportProject = vi.fn();
    const { rerender } = topBar({ onExportProject });
    fireEvent.click(screen.getByRole('button', { name: 'Export project' }));
    expect(onExportProject).toHaveBeenCalledOnce();
    rerender(
      <TopBar projectName="Helmet" onOpenProjects={() => undefined} onOpenSettings={() => undefined} settingsDisabledReason={null} onExportProject={onExportProject} exporting exportDisabledReason={null} onDownloadModel={() => undefined} downloadingModel={false} downloadModelDisabledReason={null} />,
    );
    expect(screen.getByRole('button', { name: 'Export project' }).getAttribute('aria-busy')).toBe('true');
  });

  it('projects R13 with a set open or a task running Export is disabled and its tooltip says why', () => {
    const onExportProject = vi.fn();
    topBar({ onExportProject, exportDisabledReason: 'Exit projection mode to export.' });
    const exportButton = screen.getByRole('button', { name: 'Export project' });
    expect((exportButton as HTMLButtonElement).disabled).toBe(true);
    expect(describeTooltipOf(exportButton)).toContain('Exit projection mode to export.');
    fireEvent.click(exportButton);
    expect(onExportProject).not.toHaveBeenCalled();
  });

  it('textures R15 the Download model icon (a cube with a down arrow) sits next to Export project and downloads the model', () => {
    const onDownloadModel = vi.fn();
    topBar({ onDownloadModel });
    const names = screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
    expect(names.indexOf('Download model')).toBe(names.indexOf('Export project') + 1);
    const button = screen.getByRole('button', { name: 'Download model' });
    expect(openTooltipTextOf(button)).toBe('Download model');
    expect(button.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('model-download');
    fireEvent.click(button);
    expect(onDownloadModel).toHaveBeenCalledOnce();
  });

  it('textures R16 Download model is busy while it runs, and disabled with its reason while a task runs or the model is not shown', () => {
    const onDownloadModel = vi.fn();
    topBar({ onDownloadModel, downloadingModel: true });
    expect(screen.getByRole('button', { name: 'Download model' }).getAttribute('aria-busy')).toBe('true');
    cleanup();
    topBar({ onDownloadModel, downloadModelDisabledReason: 'Wait for the current task to finish.' });
    const button = screen.getByRole('button', { name: 'Download model' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute('aria-description')).toBe('Wait for the current task to finish.');
    fireEvent.click(button);
    expect(onDownloadModel).not.toHaveBeenCalled();
  });

  it('projects R13 when both Export and Settings are blocked each keeps its own reason', () => {
    topBar({ exportDisabledReason: 'Exit projection mode to export.', settingsDisabledReason: 'Wait for the current task to finish.' });
    expect(screen.getByRole('button', { name: 'Export project' }).getAttribute('aria-description')).toBe('Exit projection mode to export.');
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-description')).toBe('Wait for the current task to finish.');
  });
});
