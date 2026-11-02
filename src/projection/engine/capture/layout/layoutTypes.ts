// Records and policy shape of the atlas layout (R49, atlas-layout-architecture.md). No imports: the pure layout code and the
// capture records both build on these.

// A rectangle in fractions of its parent, origin at the top-left (the data-model trim rect and crop rect).
export interface FractionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// A rectangle in whole pixels, origin at the top-left.
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// A canvas in pixels (custom generation R9): what a sheet is drawn on, not necessarily square.
export interface CanvasSize {
  width: number;
  height: number;
}

export interface TileSize {
  w: number;
  h: number;
}

// What the scale rule sees for one core view: the weight square's side n_i, the trim in pixels of that square and the atlas.
export interface ScaleInput {
  atlasPx: number;
  gapPx: number;
  squarePx: number;
  trimWidthPx: number;
  trimHeightPx: number;
}

// One way to score a free slot for an item (lower is better). Ties go to the smaller slot y, then the smaller slot x.
export interface PlacementRule {
  name: string;
  score(slot: PixelRect, item: TileSize): number;
}

// The result of packTiles: tile rectangles (without the gap) in the atlas, and which (order, rule) of the enumeration won.
export interface TilePacking {
  cores: PixelRect[]; // layer order
  aux: PixelRect[]; // the order the aux tiles were given
  orderIndex: number;
  ruleName: string;
}

// One camera's place in the atlas (R49). `content` is where its snapshot is drawn (the crop rect in pixels); `window` is the part
// of the camera's square frustum that this drawing shows (the whole square, {0,0,1,1}, in the untrimmed layout).
export interface TilePlacement {
  cameraIndex: number; // into the camera list given to the layout: 0-5 core in layer order, then aux in pick order
  content: PixelRect;
  cropRect: FractionRect;
  trimRect: FractionRect; // of the camera's square
  window: FractionRect; // of the camera's square, the sub-window rendered into `content`
  squarePx: number; // the side the full square frustum would have at the scale of this tile (N_i, n_a)
}

export interface AtlasLayout {
  tiles: TilePlacement[]; // the six core tiles in layer order, then the kept aux tiles in pick order
  layout: 'trimmed' | 'square';
  shrinkShare: number; // the shared tolerance share s (0 for the square layout)
  auxSidePx: number; // n_a, 0 when there are no aux tiles
  droppedAuxIndices: number[]; // aux positions (0-based in the aux list given) that did not fit, in the order they were given up
}

interface AuxSideRange {
  minShare: number; // of the atlas side
  maxShare: number;
}

// Everything R49 allows to change later sits here and is read by the algorithms as an argument, never as a constant.
export interface LayoutPolicy {
  coreWeights: readonly number[]; // fraction of the atlas side, layer order Front, Right, Back, Left, Top, Bottom
  coreTolerances: readonly number[]; // largest share a core square may end up below its appointed size, same order
  trimGrowthShare: number; // trim growth, as a share of the weight square's side (the gap is the floor)
  gapPx(atlasPx: number): number;
  auxSideRange: AuxSideRange;
  shrinkSearchSteps: number;
  auxSearchSteps: number;
  scaleRule(input: ScaleInput): number; // k_i: the factor that takes the trim to its appointed size (never below 1)
  shrinkRule(fullFactor: number, shrinkShare: number, tolerance: number): number; // k_i(s)
  placementRules: readonly PlacementRule[];
  dropRule(keptAuxIndices: readonly number[]): readonly number[]; // the aux views left after one more is given up
}
