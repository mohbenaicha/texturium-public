import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelOverlays } from '../../src/viewport/modelOverlays';

const MASKS = { labels: new Uint8Array([0, 1, 1, 0]), size: 2, palette: [{ hex: '#ff0000' }, { hex: '#00ff00' }], on: true, opacity: 0.5, highlight: null };

function setup() {
  const mesh = new Mesh<BufferGeometry>(new BoxGeometry(), new MeshBasicMaterial());
  const root = new Group().add(mesh);
  const overlays = createModelOverlays(root);
  return { mesh, overlays };
}

const geometriesOf = (mesh: Mesh) => mesh.children.map((child) => (child as Mesh).geometry);

describe('model overlays', () => {
  it('viewport-layout R30 mask-mode R20 mode R16 each overlay adds one copy per mesh, and dispose takes all away', () => {
    const { mesh, overlays } = setup();
    overlays.setWireframe(true);
    overlays.setMasks(MASKS);
    overlays.flash(new MeshBasicMaterial());
    expect(mesh.children).toHaveLength(3);
    overlays.dispose();
    expect(mesh.children).toHaveLength(0);
  });

  it('mode R16 mask-mode R20 dropping the geometry copies takes the flash and mask copies and leaves the wireframe', () => {
    const { mesh, overlays } = setup();
    overlays.setWireframe(true);
    overlays.setMasks(MASKS);
    overlays.flash(new MeshBasicMaterial());
    overlays.dropGeometryCopies();
    expect(mesh.children).toHaveLength(1);
  });

  it.each([
    [true, 2],
    [false, 1],
  ])('viewport-layout R30 mask-mode R20 rebuilding with wireframe %s builds the copies on the new geometry', (wireframe, copies) => {
    const { mesh, overlays } = setup();
    overlays.setWireframe(wireframe);
    overlays.setMasks(MASKS);
    mesh.geometry = new PlaneGeometry();
    overlays.rebuildGeometryCopies(wireframe, MASKS);
    expect(geometriesOf(mesh)).toEqual(Array.from({ length: copies }, () => mesh.geometry));
  });
});
