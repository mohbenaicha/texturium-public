import { CORE_CAMERA_NAMES, type CustomPlanRecord, type UserCameraRecord } from './planTypes';

// custom-cameras R3: the one list of a plan's cameras, as the screen labels them and as the prompt names them.
export interface PlanCameraName {
  label: string;
  promptName: string;
}

const SIDE_NAMES = ['front', 'front-right', 'right', 'back-right', 'back', 'back-left', 'left', 'front-left'];
const TILTED_ABOVE_DEG = 30;
const POLE_ABOVE_DEG = 80;

// Math.round sends a tie to the higher multiple, as the wrapped azimuth is never negative.
function describeDirection({ azimuthDeg, elevationDeg }: UserCameraRecord): string {
  if (elevationDeg > POLE_ABOVE_DEG) return 'top';
  if (elevationDeg < -POLE_ABOVE_DEG) return 'bottom';
  const wrapped = ((azimuthDeg % 360) + 360) % 360;
  const side = SIDE_NAMES[Math.round(wrapped / 45) % SIDE_NAMES.length]!;
  if (elevationDeg > TILTED_ABOVE_DEG) return `${side}, from above`;
  return elevationDeg < -TILTED_ABOVE_DEG ? `${side}, from below` : side;
}

export function listPlanCameras(plan: CustomPlanRecord): PlanCameraName[] {
  if (!plan.userCameras) return CORE_CAMERA_NAMES.map((name) => ({ label: name, promptName: name }));
  const uses = new Map<string, number>();
  return plan.userCameras.map((camera, index) => {
    const name = describeDirection(camera);
    const use = (uses.get(name) ?? 0) + 1;
    uses.set(name, use);
    return { label: `Camera ${index + 1}`, promptName: use === 1 ? name : `${name} (${use})` };
  });
}
