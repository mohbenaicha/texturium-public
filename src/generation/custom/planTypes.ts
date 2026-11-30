import type { Provider } from '../../keys';
import type { ResolutionKey } from '../catalog/modelTypes';

// Custom generation data model: the plan stores camera indices and settings, never canvases or pixel sizes (R9 derives them).
export const CORE_CAMERA_NAMES: readonly string[] = ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom'];
export const CORE_CAMERA_COUNT = CORE_CAMERA_NAMES.length;
export const MAX_CORE_SHEETS = 6;

export interface SheetSettings {
  provider: Provider;
  modelId: string;
  resolutionKey: ResolutionKey;
  quality: string | null;
}

export interface CoreSheetPlan {
  cameras: number[]; // core indices 0-5 (or indices into `userCameras`), each at most once in the whole plan, in order
  settings: SheetSettings;
}

export interface AuxSheetPlan {
  settings: SheetSettings;
}

export const MAX_USER_CAMERAS = 6;

// custom-cameras: the direction the user looked from and the square they framed. The three lengths are in model radii (engine `model.bounds`).
export interface UserCameraRecord {
  azimuthDeg: number;
  elevationDeg: number;
  halfInRadii: number;
  rightInRadii: number; // the square's centre from the model centre, along the camera's right axis
  upInRadii: number; // and along its up axis
}

export interface CustomPlanRecord {
  sheets: CoreSheetPlan[]; // 0 to 6; the first is the lead (R5)
  aux: AuxSheetPlan | null; // null: no aux sheet
  userCameras?: UserCameraRecord[]; // 1 to 6; present, the sheets' camera indices count into it (custom-cameras R1)
}

export interface NamedPlanRecord {
  name: string;
  plan: CustomPlanRecord;
}
