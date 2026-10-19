// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectListView } from '../../../src/projects/ui/ProjectListView';
import { storeWithFullProject } from '../zip/zipFixtures';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:thumb');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('ProjectListView reads', () => {
  it('R10 showing the list reads every project\'s thumbnail and no file', async () => {
    const { store, blobs } = await storeWithFullProject();
    const get = vi.spyOn(blobs, 'get');
    const loadThumbnail = vi.spyOn(store, 'loadThumbnail');
    render(<ProjectListView store={store} onOpen={vi.fn()} />);
    await screen.findByText('Skarrik helmet');
    await waitFor(() => expect(loadThumbnail).toHaveBeenCalledTimes(1));
    await Promise.all(loadThumbnail.mock.results.map((call) => call.value as Promise<unknown>)); // the lookups have finished, not only started
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled()); // and the card has taken the picture
    expect(get).not.toHaveBeenCalled();
  });
});
