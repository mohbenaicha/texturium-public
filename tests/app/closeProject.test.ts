import { describe, expect, it, vi } from 'vitest';
import { closeProject } from '../../src/app/closeProject';

function steps(overrides: Partial<Parameters<typeof closeProject>[0]> = {}) {
  const order: string[] = [];
  const parts = {
    saveThumbnail: vi.fn(async () => {
      order.push('thumbnail');
    }),
    forgetOpenProject: vi.fn(async () => {
      order.push('forget');
    }),
    showList: vi.fn(() => {
      order.push('list');
    }),
    isStillOpen: () => true,
    ...overrides,
  };
  return { parts, order };
}

describe('closeProject', () => {
  it('projects R5 R7 the thumbnail is saved, then the project is forgotten, then the list is shown', async () => {
    const { parts, order } = steps();
    await closeProject(parts);
    expect(order).toEqual(['thumbnail', 'forget', 'list']);
  });

  it('projects R5 a project view that was left while the thumbnail was saving does not forget the newer project or change the address', async () => {
    let open = true;
    const { parts } = steps({
      saveThumbnail: vi.fn(async () => {
        open = false;
      }),
      isStillOpen: () => open,
    });
    await closeProject(parts);
    expect(parts.forgetOpenProject).not.toHaveBeenCalled();
    expect(parts.showList).not.toHaveBeenCalled();
  });

  it('projects R5 a thumbnail step that throws still closes the project', async () => {
    const { parts } = steps({
      saveThumbnail: vi.fn(async () => {
        throw new Error('no canvas');
      }),
    });
    await closeProject(parts);
    expect(parts.showList).toHaveBeenCalled();
  });
});
