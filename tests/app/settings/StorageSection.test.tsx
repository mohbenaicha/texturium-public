// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageSection } from '../../../src/app/settings/StorageSection';
import type { ProjectImportState } from '../../../src/projects/ui/ImportProjectButton';
import type { StorageEstimate } from '../../../src/projects/storage/storageHealth';

afterEach(cleanup);

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

const idleImport = (overrides: Partial<ProjectImportState> = {}): ProjectImportState => ({ importing: false, progress: null, message: null, error: null, start: vi.fn(async () => undefined), ...overrides });

function show(options: { estimate?: StorageEstimate | null; persist?: () => Promise<boolean>; projectImport?: ProjectImportState } = {}) {
  const store = {
    estimateStorage: vi.fn(async () => (options.estimate === undefined ? { usedBytes: 412 * MIB, quotaBytes: 8 * GIB } : options.estimate)),
    requestPersistence: vi.fn(options.persist ?? (async () => true)),
  };
  render(<StorageSection store={store} projectImport={options.projectImport ?? idleImport()} />);
  return store;
}

describe('StorageSection', () => {
  it('settings R10 shows the usage in the units of the storage warning', async () => {
    show();
    await waitFor(() => expect(screen.getByText('412 MB of 8 GB used')).toBeTruthy());
  });

  it('settings R10 says usage is unknown when the browser gives no estimate', async () => {
    const store = show({ estimate: null });
    await waitFor(() => expect(store.estimateStorage).toHaveBeenCalled());
    expect(await screen.findByText('Usage unknown')).toBeTruthy();
  });

  it('settings R10 shows the low-space warning text when space is low, and not otherwise', async () => {
    show({ estimate: { usedBytes: GIB - 120 * MIB, quotaBytes: GIB } });
    expect(await screen.findByText(/Browser storage is almost full: 120 MB free of 1 GB\./)).toBeTruthy();
    cleanup();
    show();
    await screen.findByText('412 MB of 8 GB used');
    expect(screen.queryByText(/almost full/)).toBeNull();
  });

  it('settings R10 Keep my data asks the browser and reports agreed in words, busy while it asks', async () => {
    let answer: (agreed: boolean) => void = () => undefined;
    const store = show({ persist: () => new Promise<boolean>((resolve) => void (answer = resolve)) });
    fireEvent.click(screen.getByRole('button', { name: 'Keep my data' }));
    expect(screen.getByRole('button', { name: /Keep my data/ }).getAttribute('aria-busy')).toBe('true');
    expect(store.requestPersistence).toHaveBeenCalledOnce();
    answer(true);
    expect(await screen.findByText("Your browser will keep this site's data.")).toBeTruthy();
  });

  it('settings R10 a browser that does not agree, or cannot, gets the export advice', async () => {
    show({ persist: async () => false });
    fireEvent.click(screen.getByRole('button', { name: 'Keep my data' }));
    expect(await screen.findByText(/did not agree \(or does not support it\)\. Export your projects to keep copies\./)).toBeTruthy();
  });

  it('settings R10 the note explains eviction and where Export is', () => {
    show();
    expect(screen.getByText(/may delete site data when space runs low/)).toBeTruthy();
    expect(screen.getByText(/Export project/)).toBeTruthy();
  });

  it('settings R11 has the shared Import project control, and after an import says what was imported and where it is', () => {
    show({ projectImport: idleImport({ message: 'Imported Helmet.' }) });
    expect(screen.getByRole('button', { name: 'Import project' })).toBeTruthy();
    expect(screen.getByText('Imported Helmet.')).toBeTruthy();
    expect(screen.getByText(/in the project list/)).toBeTruthy();
  });

  it('settings R11 an import started elsewhere shows as busy here', () => {
    show({ projectImport: idleImport({ importing: true, progress: 0.5 }) });
    expect(screen.getByRole('button', { name: /Import project/ }).getAttribute('aria-busy')).toBe('true');
  });
});
