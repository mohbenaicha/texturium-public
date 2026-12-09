// Engine R63, R64, R66: a Layer drag that is not written into the brush maps yet. The maps stay relative to the layer values the
// drag began at; this gives where a spot stands now. The live view and the release pass share it. Needs levelRule.glsl in front.
uniform int uDragKind; // 0 no drag, 1 Add/Remove, 2 Equalize/Restore
uniform float uBaseValue[6]; // the layer values the drag began at
uniform vec3 uDragSteps; // shift, floor, ceiling in drag coordinates (weights/levelRule.ts DragSteps)
uniform float uDragged[6]; // 1 for the layers the drag moves

// `value` is the layer's value now.
float draggedLevel(int i, float stored, float value) {
  if (uDragKind == 0) return value + 0.5 * (stored - 1.0);
  float level = uBaseValue[i] + 0.5 * (stored - 1.0);
  if (uDragged[i] < 0.5) return level;
  if (uDragKind == 1) return clamp(levelFromDrag(clamp(levelToDrag(level) + uDragSteps.x, uDragSteps.y, uDragSteps.z)), 0.0, 1.0);
  return min(clamp(level + value - uBaseValue[i], 0.0, 1.0), max(level, 0.9));
}
