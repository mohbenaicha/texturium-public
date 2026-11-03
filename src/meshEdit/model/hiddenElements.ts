import type { EditableMesh } from './editableMesh';

/** The full index cut in two: the triangles to draw and the hidden ones (R11). */
export function splitIndexByVisibility(mesh: EditableMesh): { visible: Uint32Array; hidden: Uint32Array } {
  const triangleCount = mesh.index.length / 3;
  let hiddenCount = 0;
  for (let t = 0; t < triangleCount; t += 1) hiddenCount += mesh.hidden[t] ? 1 : 0;
  const visible = new Uint32Array((triangleCount - hiddenCount) * 3);
  const hidden = new Uint32Array(hiddenCount * 3);
  let v = 0;
  let h = 0;
  for (let t = 0; t < triangleCount; t += 1) {
    const target = mesh.hidden[t] ? hidden : visible;
    const at = mesh.hidden[t] ? h : v;
    target.set(mesh.index.subarray(t * 3, t * 3 + 3), at);
    if (mesh.hidden[t]) h += 3;
    else v += 3;
  }
  return { visible, hidden };
}

/** An element counts as hidden when any of its triangles is (R10). */
export function hiddenElementsOf(mesh: EditableMesh): Set<number> {
  const elements = new Set<number>();
  for (let t = 0; t < mesh.hidden.length; t += 1) if (mesh.hidden[t]) elements.add(mesh.elementOfTriangle[t]!);
  return elements;
}

/** Hides or shows whole elements; returns the triangles whose flag changed, so history can undo exactly those. */
export function setElementsHidden(mesh: EditableMesh, elements: ReadonlySet<number>, hidden: boolean): number[] {
  const changed: number[] = [];
  const flag = hidden ? 1 : 0;
  for (let t = 0; t < mesh.hidden.length; t += 1) {
    if (!elements.has(mesh.elementOfTriangle[t]!) || mesh.hidden[t] === flag) continue;
    mesh.hidden[t] = flag;
    changed.push(t);
  }
  return changed;
}
