import { Vector3 } from 'three';

// Stands in for the viewport handle in mode tests: the canvas shows a flat model, one world unit = `pxPerWorld` pixels (change it to zoom),
// a pointer at (x, y) hits the model at world (x / 100, y / 100, 0) unless `hitsModel` says the model is not there. Counts every pick.
export interface FakeViewportHandle {
  pxPerWorld: number;
  hitsModel: (clientX: number, clientY: number) => boolean;
  readonly pickCount: () => number;
  readonly canvasElement: HTMLCanvasElement;
  pickSurfacePoint(clientX: number, clientY: number): { point: Vector3; normal: Vector3 } | null;
  worldRadiusAt(point: Vector3, sizePx: number): number;
  pixelsAt(point: Vector3, radiusWorld: number): number;
  onCameraChange(listener: (viewDirection: Vector3) => void): () => void;
  moveCamera(): void; // what the viewport does once per frame while the camera moves
  deliverCameraDirection(direction: Vector3): void; // the same, with the way the camera now looks
  cameraListenerCount(): number;
}

export function createFakeViewportHandle(): FakeViewportHandle {
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20, right: 810, bottom: 620, width: 800, height: 600, x: 10, y: 20, toJSON: () => ({}) });
  const listeners = new Set<(viewDirection: Vector3) => void>();
  let picks = 0;
  const handle: FakeViewportHandle = {
    pxPerWorld: 100,
    hitsModel: () => true,
    pickCount: () => picks,
    canvasElement: canvas,
    pickSurfacePoint(clientX, clientY) {
      picks += 1;
      return handle.hitsModel(clientX, clientY) ? { point: new Vector3(clientX / 100, clientY / 100, 0), normal: new Vector3(0, 0, 1) } : null;
    },
    worldRadiusAt: (_point, sizePx) => sizePx / handle.pxPerWorld,
    pixelsAt: (_point, radiusWorld) => radiusWorld * handle.pxPerWorld,
    onCameraChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    moveCamera: () => handle.deliverCameraDirection(new Vector3(0, 0, -1)),
    deliverCameraDirection: (direction) => [...listeners].forEach((listener) => listener(direction)),
    cameraListenerCount: () => listeners.size,
  };
  return handle;
}
