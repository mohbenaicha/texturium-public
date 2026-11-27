import { Box3, Sphere, type BufferGeometry } from 'three';
import { removeHiddenTriangles } from '../hiddenMarks';
import type { ModelAsset } from './loadModelAsset';
import { createModelSmoothing } from './modelSmoothing';

/** The geometry one mesh of the shown model takes over: every triangle, and the hidden flags per triangle (undefined = none hidden). */
export interface GeometryReplacement {
  ordinal: number;
  full: BufferGeometry;
  hidden: Uint8Array | undefined;
}

interface ModelGeometryHooks {
  onSwapping(): void; // the old geometry is about to be freed: whatever shares it lets go
  onRebuilt(): void; // the meshes draw other geometry now
}

interface ModelGeometry {
  smooth(asset: ModelAsset, angleDeg: number): void; // now, whether or not the geometry is locked (a model being loaded)
  requestSmoothing(asset: ModelAsset, angleDeg: number): void; // soon; nothing while locked
  setLocked(locked: boolean): void;
  replace(asset: ModelAsset, replacements: readonly GeometryReplacement[], angleDeg: number): Box3 | null; // the new box of the model, or null (nothing changed) when a mesh is unknown
  dispose(asset: ModelAsset): void; // puts the model's own geometry back and frees what smoothing built
}

// Owns the geometry the shown model draws: auto smooth, the lock the mesh edit mode holds on it, and swapping edited geometry in.
export function createModelGeometry({ onSwapping, onRebuilt }: ModelGeometryHooks): ModelGeometry {
  const smoothing = createModelSmoothing();
  let locked = false;

  return {
    smooth(asset, angleDeg) {
      smoothing.apply(asset.root, angleDeg);
    },
    requestSmoothing(asset, angleDeg) {
      if (!locked) smoothing.request(asset.root, angleDeg, onRebuilt);
    },
    setLocked(next) {
      locked = next;
      if (locked) smoothing.cancel(); // a request already waiting would swap the geometry under the mode
    },
    replace(asset, replacements, angleDeg) {
      const records = replacements.map((replacement) => asset.meshes.find((candidate) => candidate.ordinal === replacement.ordinal));
      if (records.some((record) => record === undefined)) return null;
      onSwapping();
      smoothing.cancel();
      smoothing.dispose(asset.root); // forgets the old geometry the creased copies were built from
      replacements.forEach((replacement, i) => {
        const record = records[i]!;
        const drawn = record.mesh.geometry;
        const old = record.full;
        record.full = replacement.full;
        record.hidden = replacement.hidden;
        record.mesh.geometry = replacement.hidden ? removeHiddenTriangles(replacement.full, replacement.hidden) : replacement.full;
        if (drawn !== old) drawn.dispose();
        old.dispose();
      });
      if (!locked) smoothing.apply(asset.root, angleDeg);
      onRebuilt();
      const bounds = new Box3().setFromObject(asset.root);
      const sphere = bounds.getBoundingSphere(new Sphere());
      asset.bounds.center.copy(sphere.center);
      asset.bounds.radius = sphere.radius;
      return bounds;
    },
    dispose(asset) {
      smoothing.dispose(asset.root);
    },
  };
}
