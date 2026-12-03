import { useEffect, useMemo, useRef, useState } from 'react';
import type { Provider } from '../../../keys';
import { useRevealOnTour } from '../../../tutorial';
import { Button, Icon, Tabs } from '../../../ui-kit';
import { listPlanCameras } from '../../custom/planCameras';
import { addSheet, addUserCamera, applySettingsToAll, assignCamera, describePlanProblem, removeSheet, removeUserCamera, reorderSheets, setAuxIncluded, unassignCamera, updateSheetSettings } from '../../custom/planEditing';
import { MAX_CORE_SHEETS, MAX_USER_CAMERAS, type CustomPlanRecord, type NamedPlanRecord, type SheetSettings, type UserCameraRecord } from '../../custom/planTypes';
import type { SheetPreview, SnapshotTrim } from '../../custom/sheetPreview';
import { buildPresetPlan, buildPresetSettings, detectPreset, pickPresetModel, type PresetName } from '../../custom/presets';
import { describeSheetProblem } from '../../generateAvailability';
import type { ModelCatalog } from '../../generateStore';
import type { AtlasRender } from '../../atlasRender';
import { AtlasPreviewViewer } from '../AtlasPreviewViewer';
import { AtlasRenderSelect } from '../AtlasRenderSelect';
import { AssignmentOverlay } from '../assignment/AssignmentOverlay';
import type { AssignmentCardView, AssignmentItem, ViewFrame } from '../assignment/assignmentTypes';
import { PlanToolbar } from '../assignment/PlanToolbar';
import { AuxSheetCard } from './AuxSheetCard';
import { CameraThumb } from './CameraThumb';
import { SheetPreviewCanvas } from './SheetPreviewCanvas';
import { SheetSettingsFields } from './SheetSettingsFields';
import { useAuxPreview } from './useAuxPreview';
import { REVEAL_SETUP_CUSTOM, REVEAL_SETUP_PLACEMENT, useSetupDrafts, type SetupTab } from './useSetupDrafts';

/** custom-cameras R17, R19: what the overlay needs from the app for the person's own cameras. */
export interface UserViewPorts {
  picturesOf: (cameras: UserCameraRecord[]) => { snapshots: Blob[] | null; trims: SnapshotTrim[] | null; problem: string | null }; // of exactly these cameras; both null while they are rendered
  onShow: (cameras: UserCameraRecord[] | null, withAux: boolean) => void; // the visible tab's cameras (null on Simple) and whether its plan wants auxiliary views (R27), whenever either changes
  onPlace: (room: number) => Promise<UserCameraRecord[]>; // the person places up to `room` cameras (custom-cameras R28); none when they cancel
  onCancelPlace: () => void; // ends a placement under way as its Cancel does (app/tutorial R9)
}

export interface SetupOverlayProps {
  activePlan: CustomPlanRecord | null; // the confirmed plan the overlay opens on; null before the first Confirm
  snapshots: Blob[] | null; // six, in core order; null while they are taken (R3)
  trims: SnapshotTrim[] | null; // each core camera's silhouette box, to cut the snapshots to (R3); null until measured
  previewsOf: (plan: CustomPlanRecord) => (SheetPreview | null)[]; // the canvas and tile placement of each sheet in plan order, the aux sheet last (R5)
  catalog: ModelCatalog;
  hasKey: Record<Provider, boolean>;
  maxTextureSize: number;
  today: string;
  savedSetups: NamedPlanRecord[];
  onConfirm: (plan: CustomPlanRecord) => void;
  onCancel: () => void;
  onSaveSetup: (name: string, plan: CustomPlanRecord) => void;
  onDeleteSetup: (name: string) => void;
  atlasRender: AtlasRender; // R52: the panel's Atlas render, shown in the toolbar
  onAtlasRenderChange: (render: AtlasRender) => void;
  auxiliary?: boolean; // false from Metal-Roughness (mask-generation R17): no auxiliary card, the aux sheet is not judged and no auxiliary view is chosen; true by default
  onPreviewAux?: (plan: CustomPlanRecord) => Promise<{ ok: true; value: Blob } | { ok: false; error: string }>; // R51: the aux sheet as a run would send it, for this plan; no Preview atlas button without it
  userViews: UserViewPorts;
}

const PRESETS: readonly { id: PresetName; label: string }[] = [
  { id: 'default', label: 'Default: 4 images' },
  { id: 'two-two-two', label: '2-2-2: 3 images of 2 views' },
  { id: 'three-images', label: '3-3: 2 images of 3 views' },
];

const FALLBACK_SETTINGS: SheetSettings = { provider: 'openai', modelId: '', resolutionKey: '1K', quality: null };
const SETUP_TABS: { value: SetupTab; label: string; tutorial?: string }[] = [
  { value: 'simple', label: 'Simple' },
  { value: 'custom', label: 'Custom', tutorial: 'setup-tab-custom' },
];
const NO_CAMERA_REASON = 'Add a snapshot first.'; // custom-cameras R15

/**
 * Custom R2-R8, custom-cameras R14-R19: the projection app's setup overlay, an adapter over the shared AssignmentOverlay (prep S3 R24). It holds a plan per tab and their edits; the items
 * are the six core cameras (Simple) or the person's own (Custom), the cards are the sheets, and the fixed card is the auxiliary sheet. While a camera is placed it draws nothing.
 */
export function SetupOverlay({ activePlan, snapshots, trims, previewsOf, catalog, hasKey, maxTextureSize, today, savedSetups, onConfirm, onCancel, onSaveSetup, onDeleteSetup, atlasRender, onAtlasRenderChange, auxiliary = true, onPreviewAux, userViews }: SetupOverlayProps): React.JSX.Element {
  const presetModel = pickPresetModel(catalog, hasKey);
  const defaults = presetModel === null ? FALLBACK_SETTINGS : buildPresetSettings(presetModel);
  const { tab, plan, showTab, editPlan, openPlan } = useSetupDrafts(activePlan, presetModel === null ? { sheets: [], aux: null } : buildPresetPlan('default', presetModel), defaults);
  const [syncSettings, setSyncSettings] = useState(true); // R5: on at first
  const [placing, setPlacing] = useState(false);
  useRevealOnTour(REVEAL_SETUP_CUSTOM, { open: () => showTab('custom'), close: () => showTab('simple'), isReady: () => tab === 'custom' });
  useRevealOnTour(REVEAL_SETUP_PLACEMENT, { open: () => void placeCameras(), close: () => userViews.onCancelPlace() });
  const auxPreview = useAuxPreview(onPreviewAux, placing ? null : plan);
  const fields = { catalog, hasKey, maxTextureSize, today };

  const cameras = tab === 'custom' ? (plan.userCameras ?? []) : null;
  const noCamera = cameras?.length === 0;
  const { onShow } = userViews;
  const shownKey = JSON.stringify(cameras);
  const withAux = auxiliary && plan.aux !== null; // custom-cameras R27
  useEffect(() => {
    onShow(JSON.parse(shownKey) as UserCameraRecord[] | null, withAux);
  }, [shownKey, withAux, onShow]);
  // custom-cameras R19: with no camera there is nothing to render, and nothing is asked for.
  const pictures = cameras === null ? { snapshots, trims, problem: null } : noCamera ? { snapshots: null, trims: null, problem: null } : userViews.picturesOf(cameras);
  const busy = !noCamera && pictures.snapshots === null && pictures.problem === null;
  const previews = useMemo(() => (noCamera ? [] : previewsOf(plan)), [previewsOf, plan, noCamera]);

  const items: AssignmentItem[] = (noCamera ? [] : listPlanCameras(plan)).map(({ label }, camera) => ({
    id: camera,
    name: label,
    thumb: <CameraThumb blob={pictures.snapshots?.[camera] ?? null} trim={pictures.trims?.[camera] ?? null} />,
    ...(cameras === null ? {} : { onRemove: () => editPlan((current) => removeUserCamera(current, camera)) }),
  }));
  // R5: with Sync settings on, one image's settings go to every image.
  const changeSettings = (target: number | 'aux', settings: SheetSettings): void => {
    editPlan((current) => (syncSettings ? applySettingsToAll(current, settings) : updateSheetSettings(current, target, settings)));
  };
  const cards: AssignmentCardView[] = plan.sheets.map((sheet, index) => ({
    itemIds: sheet.cameras,
    preview: ((preview) => (preview === null || preview === undefined ? null : (frame: ViewFrame) => <SheetPreviewCanvas preview={preview} snapshots={pictures.snapshots} trims={pictures.trims} frame={frame} />))(previews[index]),
    settings: <SheetSettingsFields {...fields} name={`Image ${index + 1}`} settings={sheet.settings} onChange={(settings) => changeSettings(index, settings)} />,
  }));
  const judged = auxiliary ? plan : { ...plan, aux: null }; // R17: a mask run never uses the aux sheet, so its model cannot block Confirm
  const problem = noCamera
    ? NO_CAMERA_REASON
    : (pictures.problem ?? describePlanProblem(judged, (settings, isLead) => describeSheetProblem({ catalog, hasKey }, settings, isLead || !auxiliary))); // masks: no reference images, every sheet is a lead

  // custom-cameras R17, R28: placement only ever appends cameras to the draft.
  const placeCameras = async (): Promise<void> => {
    setPlacing(true);
    const placed = await userViews.onPlace(MAX_USER_CAMERAS - (cameras?.length ?? 0));
    setPlacing(false);
    if (placed.length > 0) editPlan((current) => placed.reduce(addUserCamera, current));
  };
  const addSlot = useRef<HTMLDivElement>(null);
  const wasPlacing = useRef(false);
  useEffect(() => {
    if (!placing && wasPlacing.current) addSlot.current?.querySelector('button')?.focus(); // back from placement
    wasPlacing.current = placing;
  }, [placing]);
  const full = (cameras?.length ?? 0) >= MAX_USER_CAMERAS;
  const addSnapshot = cameras === null ? undefined : (
    <div className="setup-add-snapshot" data-tutorial="setup-add" ref={addSlot}>
      <Button icon={<Icon name="plus" />} disabled={full} onClick={() => void placeCameras()}>Add snapshot</Button>
      {full && <span>Six cameras at most</span>}
    </div>
  );

  const toolbar = (
    <PlanToolbar
      presets={cameras !== null ? [] : PRESETS} // custom-cameras R15: presets arrange the core cameras
      activePreset={cameras !== null || presetModel === null ? 'custom' : detectPreset(plan, presetModel)}
      chosenSetup={savedSetups.find((setup) => JSON.stringify(setup.plan) === JSON.stringify(plan))?.name ?? null}
      presetsEnabled={cameras === null && presetModel !== null}
      saveBlockedReason={noCamera ? NO_CAMERA_REASON : null}
      savedSetups={savedSetups}
      syncSettings={syncSettings}
      namePlaceholder="Orc head"
      onSyncSettingsChange={(on) => {
        setSyncSettings(on);
        if (!on) return;
        editPlan((current) => {
          const lead = current.sheets[0]?.settings ?? current.aux?.settings;
          return lead === undefined ? current : applySettingsToAll(current, lead);
        });
      }}
      onPreset={(preset) => presetModel !== null && openPlan(buildPresetPlan(preset as PresetName, presetModel))}
      onLoad={(setup) => openPlan(setup.plan)}
      onDelete={onDeleteSetup}
      onSave={(name) => onSaveSetup(name, plan)}
      extraControl={<AtlasRenderSelect value={atlasRender} onChange={onAtlasRenderChange} masks={!auxiliary} opensUp />} // R52, R53; masks: only Metal-Roughness hides the aux card
    />
  );

  return (
    <>
    <AssignmentOverlay
      suspended={placing} // custom-cameras R17: the viewport is the person's meanwhile
      itemsKey={shownKey} // custom-cameras R16
      labels={{ region: 'Custom generation setup', row: 'Snapshots', emptyDrop: 'Drop a perspective here', ...(busy ? { busy: 'Taking snapshots' } : {}) }}
      header={<Tabs tutorial="setup-tabs" label="Camera setup" tabs={SETUP_TABS} value={tab} onChange={showTab} />}
      rowLead={addSnapshot}
      items={items}
      cards={cards}
      maxCards={MAX_CORE_SHEETS}
      canRemoveCard={() => true}
      reorderable
      toolbar={toolbar}
      aux={
        auxiliary ? (
          <AuxSheetCard
            aux={plan.aux}
            preview={previews[plan.sheets.length] ?? null}
            fields={fields}
            onIncludedChange={(included) => editPlan((current) => setAuxIncluded(current, included, defaults))}
            onSettings={(settings) => changeSettings('aux', settings)}
            onPreviewAtlas={onPreviewAux === undefined || noCamera ? undefined : () => void auxPreview.show(plan)}
            previewing={auxPreview.busy}
            previewMessage={auxPreview.message}
          />
        ) : undefined
      }
      problem={problem}
      onAssign={(camera, sheet) => editPlan((current) => assignCamera(current, camera, sheet))}
      onUnassign={(camera) => editPlan((current) => unassignCamera(current, camera))}
      onReorder={(from, to) => editPlan((current) => reorderSheets(current, from, to))}
      onAddCard={() => editPlan((current) => addSheet(current, defaults))}
      onRemoveCard={(index) => editPlan((current) => removeSheet(current, index))}
      onConfirm={() => onConfirm(plan)}
      onCancel={onCancel}
    />
    {auxPreview.picture !== null && <AtlasPreviewViewer png={auxPreview.picture} onClose={auxPreview.close} />}
    </>
  );
}
