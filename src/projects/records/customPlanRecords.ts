import { FieldProblem, readChoice, readCount, readList, readNonEmptyText, readNumber, readObject, readText, type RawRecord } from './fieldReaders';
import { STORED_PROVIDERS, type StoredProvider } from './storedProviders';

// Custom generation R28 (data model): the plan a project keeps with its Generate settings. Same shapes as `generation/custom/planTypes`;
// repeated here because the project store does not import generation (A3, A5).
export interface SheetSettingsRecord {
  provider: StoredProvider;
  modelId: string; // a model the catalog may no longer list: kept, the panel marks it unavailable (R28)
  resolutionKey: '1K' | '2K' | '2.8K' | '4K' | '8K';
  quality: string | null;
}

export interface CustomPlanSheetRecord {
  cameras: number[]; // core indices 0-5, each at most once in the whole plan
  settings: SheetSettingsRecord;
}

export interface UserCameraStoredRecord {
  azimuthDeg: number;
  elevationDeg: number;
  halfInRadii: number;
  rightInRadii: number;
  upInRadii: number;
}

export interface CustomPlanStoredRecord {
  sheets: CustomPlanSheetRecord[]; // 0 to 6, the first is the lead
  aux: { settings: SheetSettingsRecord } | null;
  userCameras?: UserCameraStoredRecord[]; // 1 to 6; present, the sheets' camera indices count into it (custom-cameras R1)
}

export interface NamedPlanStoredRecord {
  name: string;
  plan: CustomPlanStoredRecord;
}

const MAX_SHEETS = 6;
const CORE_CAMERA_COUNT = 6;
const MAX_USER_CAMERAS = 6;

function readSheetSettings(value: unknown, path: string): SheetSettingsRecord {
  const raw = readObject(value, path);
  const quality = raw['quality'];
  if (quality !== null && typeof quality !== 'string') throw new FieldProblem(`${path}.quality`);
  return {
    provider: readChoice(raw['provider'], `${path}.provider`, STORED_PROVIDERS),
    modelId: readText(raw['modelId'], `${path}.modelId`),
    resolutionKey: readChoice(raw['resolutionKey'], `${path}.resolutionKey`, ['1K', '2K', '2.8K', '4K', '8K'] as const),
    quality,
  };
}

function readUserCamera(value: unknown, path: string): UserCameraStoredRecord {
  const raw = readObject(value, path);
  const field = (name: keyof UserCameraStoredRecord): number => readNumber(raw[name], `${path}.${name}`);
  const camera = { azimuthDeg: field('azimuthDeg'), elevationDeg: field('elevationDeg'), halfInRadii: field('halfInRadii'), rightInRadii: field('rightInRadii'), upInRadii: field('upInRadii') };
  if (Math.abs(camera.elevationDeg) > 90) throw new FieldProblem(`${path}.elevationDeg`);
  if (camera.halfInRadii <= 0) throw new FieldProblem(`${path}.halfInRadii`);
  return camera;
}

function readUserCameras(value: unknown, path: string): UserCameraStoredRecord[] {
  const cameras = readList(value, path, readUserCamera);
  if (cameras.length === 0 || cameras.length > MAX_USER_CAMERAS) throw new FieldProblem(path);
  return cameras;
}

export function readCustomPlan(value: unknown, path: string): CustomPlanStoredRecord {
  const raw: RawRecord = readObject(value, path);
  const userCameras = raw['userCameras'] === undefined ? undefined : readUserCameras(raw['userCameras'], `${path}.userCameras`);
  const cameraCount = userCameras?.length ?? CORE_CAMERA_COUNT;
  const used = new Set<number>();
  const sheets = readList(raw['sheets'], `${path}.sheets`, (item, itemPath) => {
    const sheet = readObject(item, itemPath);
    const cameras = readList(sheet['cameras'], `${itemPath}.cameras`, (camera, cameraPath) => {
      const index = readCount(camera, cameraPath);
      if (index >= cameraCount || used.has(index)) throw new FieldProblem(cameraPath);
      used.add(index);
      return index;
    });
    return { cameras, settings: readSheetSettings(sheet['settings'], `${itemPath}.settings`) };
  });
  if (sheets.length > MAX_SHEETS) throw new FieldProblem(`${path}.sheets`);
  const auxRaw = raw['aux'];
  if (auxRaw !== null && (auxRaw === undefined || typeof auxRaw !== 'object')) throw new FieldProblem(`${path}.aux`);
  const aux = auxRaw === null ? null : { settings: readSheetSettings(readObject(auxRaw, `${path}.aux`)['settings'], `${path}.aux.settings`) };
  return { sheets, aux, ...(userCameras ? { userCameras } : {}) };
}

// R6: the saved setups, oldest first; a name used twice keeps the later one (in the place of the first).
export function readCustomSetups(value: unknown, path: string): NamedPlanStoredRecord[] {
  const setups: NamedPlanStoredRecord[] = [];
  for (const setup of readList(value, path, (item, itemPath): NamedPlanStoredRecord => {
    const raw = readObject(item, itemPath);
    return { name: readNonEmptyText(raw['name'], `${itemPath}.name`), plan: readCustomPlan(raw['plan'], `${itemPath}.plan`) };
  })) {
    const same = setups.findIndex((kept) => kept.name === setup.name);
    if (same >= 0) setups[same] = setup;
    else setups.push(setup);
  }
  return setups;
}
