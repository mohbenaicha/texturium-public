import type { CustomPlanRecord, NamedPlanRecord, SheetSettings, UserCameraRecord } from './planTypes';

// custom-cameras R6: the setups a project still holds join the app-wide list, without repeating one that is there already.

const isSameSettings = (a: SheetSettings, b: SheetSettings): boolean => a.provider === b.provider && a.modelId === b.modelId && a.resolutionKey === b.resolutionKey && a.quality === b.quality;

const isSameCamera = (a: UserCameraRecord, b: UserCameraRecord): boolean =>
  a.azimuthDeg === b.azimuthDeg && a.elevationDeg === b.elevationDeg && a.halfInRadii === b.halfInRadii && a.rightInRadii === b.rightInRadii && a.upInRadii === b.upInRadii;

const isSameList = <T>(a: readonly T[], b: readonly T[], isSame: (x: T, y: T) => boolean): boolean => a.length === b.length && a.every((item, index) => isSame(item, b[index]!));

// Field by field, so the order the keys were written in does not matter.
function isSamePlanContent(a: CustomPlanRecord, b: CustomPlanRecord): boolean {
  const sameSheets = isSameList(a.sheets, b.sheets, (x, y) => isSameList(x.cameras, y.cameras, Object.is) && isSameSettings(x.settings, y.settings));
  const sameAux = a.aux === null || b.aux === null ? a.aux === b.aux : isSameSettings(a.aux.settings, b.aux.settings);
  return sameSheets && sameAux && isSameList(a.userCameras ?? [], b.userCameras ?? [], isSameCamera);
}

// True for `name` itself and for `name (k)`.
const isNameOrNumbered = (candidate: string, name: string): boolean => candidate === name || (candidate.startsWith(`${name} (`) && /^\d+\)$/.test(candidate.slice(name.length + 2)));

function nameThatIsFree(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let number = 2;
  while (taken.has(`${name} (${number})`)) number += 1;
  return `${name} (${number})`;
}

export function mergeSavedSetups(appSetups: readonly NamedPlanRecord[], projectSetups: readonly NamedPlanRecord[]): NamedPlanRecord[] {
  const merged = [...appSetups];
  const taken = new Set(merged.map((setup) => setup.name));
  for (const incoming of projectSetups) {
    if (merged.some((kept) => isNameOrNumbered(kept.name, incoming.name) && isSamePlanContent(kept.plan, incoming.plan))) continue;
    const name = nameThatIsFree(incoming.name, taken);
    taken.add(name);
    merged.push({ name, plan: incoming.plan });
  }
  return merged;
}
