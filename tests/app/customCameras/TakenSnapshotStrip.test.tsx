// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TakenSnapshotStrip, type TakenSnapshot } from '../../../src/app/customCameras/TakenSnapshotStrip';

afterEach(cleanup);

const camera = { azimuthDeg: 0, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
const taken: TakenSnapshot[] = [
  { key: 4, camera, picture: null },
  { key: 7, camera, picture: null },
];

describe('TakenSnapshotStrip', () => {
  it('custom-cameras R28 draws nothing while no snapshot is taken', () => {
    const { container } = render(<TakenSnapshotStrip taken={[]} onRemove={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('custom-cameras R28 numbers the snapshots by place and removes by key', () => {
    const onRemove = vi.fn();
    render(<TakenSnapshotStrip taken={taken} onRemove={onRemove} />);
    expect(screen.getByRole('list', { name: 'Snapshots taken' }).children).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove snapshot 2' }));
    expect(onRemove).toHaveBeenCalledWith(7);
  });
});
