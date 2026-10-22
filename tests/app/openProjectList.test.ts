import { describe, expect, it, vi } from 'vitest';
import { openProjectList } from '../../src/app/openProjectList';

function steps(overrides: Partial<Parameters<typeof openProjectList>[0]> = {}) {
  const order: string[] = [];
  const parts = {
    isSetOpen: true,
    leaveSet: vi.fn(async () => {
      order.push('leave');
      return true;
    }),
    close: {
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
    },
    ...overrides,
  };
  return { parts, order };
}

describe('openProjectList', () => {
  it('mode R32 "Open project" with a set open leaves it through Exit first, then closes the project', async () => {
    const { parts, order } = steps();
    await openProjectList(parts);
    expect(order).toEqual(['leave', 'thumbnail', 'forget', 'list']);
  });

  it('mode R32 when the save fails the project stays open: no thumbnail, no list', async () => {
    const { parts, order } = steps({ leaveSet: vi.fn(async () => false) });
    await openProjectList(parts);
    expect(order).toEqual([]);
    expect(parts.close.showList).not.toHaveBeenCalled();
    expect(parts.close.forgetOpenProject).not.toHaveBeenCalled();
  });

  it('mode R32 a project view that was left while the set was being saved does not save a thumbnail or touch the address', async () => {
    let open = true;
    const { parts, order } = steps({
      leaveSet: vi.fn(async () => {
        open = false;
        return true;
      }),
    });
    parts.close.isStillOpen = () => open;
    await openProjectList(parts);
    expect(order).toEqual([]);
  });

  it('mode R32 with no set open nothing is left, the project closes at once', async () => {
    const { parts, order } = steps({ isSetOpen: false });
    await openProjectList(parts);
    expect(parts.leaveSet).not.toHaveBeenCalled();
    expect(order).toEqual(['thumbnail', 'forget', 'list']);
  });
});
