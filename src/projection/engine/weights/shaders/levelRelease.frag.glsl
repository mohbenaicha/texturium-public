// Engine R63-R66: writes a released Layer drag into one layer's brush map. A moved layer's brushed pixels go where the drag takes
// them; under an upward drag a layer that was not moved is lowered where a moved one takes over. Unbrushed pixels (exactly 1)
// of a moved layer, and pixels the rule leaves alone, are written back bit for bit. Needs LAYER_PROJECTION_GLSL, gainWeight.glsl,
// levelRule.glsl, dragLevel.glsl and layerSurface.glsl in front of it.
uniform sampler2DArray uBrush;
uniform int uLayer;
uniform float uLayerValue[6]; // the values after the drag
const float UNCHANGED = 1e-4; // below a half float's step: keep the stored bits

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  float old = texelFetch(uBrush, ivec3(px, uLayer), 0).r;
  float value = uLayerValue[uLayer];
  float result = old;
  if (uDragged[uLayer] > 0.5) {
    if (old != 1.0) result = storedBrush(draggedLevel(uLayer, old, value), value);
  } else {
    float depth = texelFetch(uDepth, ivec3(px, uLayer), 0).r;
    float reach = texelFetch(uReach, ivec3(px, uLayer), 0).r * 255.0;
    if (depth < uBackground && !(uUseReach > 0.5 && reach < 0.5)) {
      vec3 world = worldAt(uLayer, px, depth);
      vec3 n = normalAt(uLayer, px, world);
      float taking = 0.0;
      vec2 inset = vec2(0.5 / uMapSize);
      for (int j = 0; j < 6; j++) {
        if (uDragged[j] < 0.5) continue;
        vec2 uvJ;
        float cosineJ;
        float reachJ;
        float visibleJ;
        if (!layerSees(j, world, n, uvJ, cosineJ, reachJ, visibleJ)) continue;
        float stored = texture(uBrush, vec3(clamp(uvJ, inset, 1.0 - inset), float(j))).r;
        taking = max(taking, levelRamp(draggedLevel(j, stored, uLayerValue[j])) * visibleJ);
      }
      float held = holdLevel(taking);
      if (taking > 0.0 && value + 0.5 * (old - 1.0) > held) result = storedBrush(held, value);
    }
  }
  if (abs(result - old) < UNCHANGED) result = old;
  gl_FragColor = vec4(result, 0.0, 0.0, 1.0);
}
