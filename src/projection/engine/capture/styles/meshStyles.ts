// Engine R10: the styles that draw the model's surface: lit grey, depth map and unlit albedo.
import {
  AmbientLight,
  DirectionalLight,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  type BufferGeometry,
  type Material,
} from 'three';
import { computeDepthRange } from '../computeDepthRange';
import type { MeshStyle } from './tileStyle';

const MODEL_GREY = 0xb8b8b8;
// How far the surface is pushed back once `polygonOffset` is switched on (by the wireframe, so its lines are not eaten).
const OFFSET = { polygonOffsetFactor: 1, polygonOffsetUnits: 1 };

function createModelScene(geometry: BufferGeometry, surface: Material): Scene {
  const mesh = new Mesh(geometry, surface);
  mesh.frustumCulled = false;
  return new Scene().add(mesh);
}

export function createGreyStyle(geometry: BufferGeometry): MeshStyle {
  const surface = new MeshLambertMaterial({ color: MODEL_GREY, ...OFFSET });
  const light = new DirectionalLight(0xffffff, 2.4);
  const scene = createModelScene(geometry, surface).add(light, light.target, new AmbientLight(0xffffff, 0.9));
  return {
    scene,
    surface,
    prepareTile: (record) => {
      light.position.fromArray(record.position);
      light.target.position.fromArray(record.target);
    },
    dispose: () => surface.dispose(),
  };
}

// R10: white where the surface is nearest and black where it is farthest, between the two distances in `uNear` and `uFar` (set per tile).
// The render target encodes to sRGB on write, so the ramp is raised to 2.2 first to come out as an even ramp in the picture.
function createDepthMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uNear: { value: 0 }, uFar: { value: 1 } },
    vertexShader: 'varying float vDepth; void main() { vec4 view = modelViewMatrix * vec4(position, 1.0); vDepth = -view.z; gl_Position = projectionMatrix * view; }',
    fragmentShader:
      'uniform float uNear; uniform float uFar; varying float vDepth; void main() { float ramp = 1.0 - clamp((vDepth - uNear) / max(uFar - uNear, 0.000001), 0.0, 1.0); gl_FragColor = vec4(vec3(pow(ramp, 2.2)), 1.0); }',
    ...OFFSET,
  });
}

export function createDepthStyle(geometry: BufferGeometry): MeshStyle {
  const surface = createDepthMaterial();
  return {
    scene: createModelScene(geometry, surface),
    surface,
    prepareTile: (record) => {
      const { near, far } = computeDepthRange(geometry, record);
      surface.uniforms['uNear']!.value = near;
      surface.uniforms['uFar']!.value = far;
    },
    dispose: () => surface.dispose(),
  };
}

// mask-generation R4: the albedo image as an sRGB map read the way a glTF reads it (v runs down the picture, so no flip); the render target encodes it back.
function createAlbedoTexture(image: ImageBitmap): Texture {
  const texture = new Texture(image as unknown as TexImageSource);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Unlit: flat colour, nothing to light. The image stays the caller's: only the texture is freed.
export function createAlbedoStyle(geometry: BufferGeometry, image: ImageBitmap): MeshStyle {
  const texture = createAlbedoTexture(image);
  const surface = new MeshBasicMaterial({ map: texture, ...OFFSET });
  return {
    scene: createModelScene(geometry, surface),
    surface,
    dispose: () => {
      surface.dispose();
      texture.dispose();
    },
  };
}
