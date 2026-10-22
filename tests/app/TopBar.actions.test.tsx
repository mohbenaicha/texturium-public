// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TopBar } from '../../src/app/TopBar';

afterEach(cleanup);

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

describe('TopBar actions', () => {
  it('settings R1 the Settings button sits after Open project and opens Settings', () => {
    const onOpenSettings = vi.fn();
    topBar({ onOpenSettings });
    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names.indexOf('Settings')).toBeGreaterThan(names.indexOf('Open project'));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it('settings R1 while a task runs Settings is disabled and the reason is visible', () => {
    const onOpenSettings = vi.fn();
    topBar({ onOpenSettings, settingsDisabledReason: 'Wait for the current task to finish.' });
    expect((screen.getByRole('button', { name: 'Settings' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Wait for the current task to finish.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onOpenSettings).not.toHaveBeenCalled();
  });

  it('projects R13 the Export project button exports and is busy while exporting', () => {
    const onExportProject = vi.fn();
    const { rerender } = topBar({ onExportProject });
    fireEvent.click(screen.getByRole('button', { name: 'Export project' }));
    expect(onExportProject).toHaveBeenCalledOnce();
    rerender(
      <TopBar shadingMode="lit" onShadingModeChange={() => undefined} onResetView={() => undefined} onOpenProject={() => undefined} onOpenSettings={() => undefined} settingsDisabledReason={null} onExportProject={onExportProject} exporting exportDisabledReason={null} />,
    );
    expect(screen.getByRole('button', { name: /Export project/ }).getAttribute('aria-busy')).toBe('true');
  });

  it('projects R13 with a set open or a task running Export is disabled and says why', () => {
    const onExportProject = vi.fn();
    topBar({ onExportProject, exportDisabledReason: 'Exit projection mode to export.' });
    expect((screen.getByRole('button', { name: 'Export project' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Exit projection mode to export.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export project' }));
    expect(onExportProject).not.toHaveBeenCalled();
  });
});
