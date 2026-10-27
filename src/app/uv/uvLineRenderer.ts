import { parseCssColour } from './cssColour';
import type { UvLayout } from './readUvLayout';
import { buildUvEdges } from './uvEdges';
import type { UvRenderer } from './uvRenderer';
import { uvToClip, type UvView } from './uvView';

const VERTEX_SHADER = `
attribute vec2 a_uv;
uniform vec3 u_view; // scale, offset x, offset y
void main() {
  gl_Position = vec4(a_uv.x * u_view.x + u_view.y, a_uv.y * u_view.x + u_view.z, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform vec4 u_colour; // premultiplied
void main() {
  gl_FragColor = u_colour;
}`;

interface GpuResources {
  program: WebGLProgram;
  buffer: WebGLBuffer;
  view: WebGLUniformLocation;
  colour: WebGLUniformLocation;
  position: number;
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function linkProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (vertex !== null && fragment !== null && program !== null) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  // attached shaders are freed together with the program
  if (vertex !== null) gl.deleteShader(vertex);
  if (fragment !== null) gl.deleteShader(fragment);
  if (program !== null && vertex !== null && fragment !== null && gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (program !== null) gl.deleteProgram(program);
  return null;
}

// Whatever was made before a step failed is deleted, so a failed build leaves nothing on the graphics card.
function buildResources(gl: WebGLRenderingContext, edges: Float32Array): GpuResources | null {
  const program = linkProgram(gl);
  if (program === null) return null;
  const buffer = gl.createBuffer();
  const view = gl.getUniformLocation(program, 'u_view');
  const colour = gl.getUniformLocation(program, 'u_colour');
  if (buffer === null || view === null || colour === null) {
    if (buffer !== null) gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    return null;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, edges, gl.STATIC_DRAW);
  return { program, buffer, view, colour, position: gl.getAttribLocation(program, 'a_uv') };
}

// The WebGL drawing of the UV lines: every distinct edge goes to the graphics card once, and a zoom or drag is only a new transform, so it costs the same for any number of triangles.
// Null when WebGL is not available. A context lost while the resources are built is not a failure: they are built again on restore.
export function createUvLineRenderer(canvas: HTMLCanvasElement, layout: UvLayout, invalidate: () => void): UvRenderer | null {
  if (typeof WebGLRenderingContext === 'undefined') return null;
  const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  if (!(gl instanceof WebGLRenderingContext)) return null;
  const edges = buildUvEdges(layout);
  let resources = buildResources(gl, edges);
  if (resources === null && !gl.isContextLost()) return null;

  const onLost = (event: Event): void => {
    event.preventDefault(); // lets the browser restore the context
    resources = null;
  };
  const onRestored = (): void => {
    resources = buildResources(gl, edges);
    invalidate();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    draw(view: UvView, frameSide: number, colour: string): void {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (resources === null || gl.isContextLost()) return;
      const clip = uvToClip(view, frameSide);
      const [red, green, blue, alpha] = parseCssColour(colour);
      gl.useProgram(resources.program);
      gl.uniform3f(resources.view, clip.scale, clip.offsetX, clip.offsetY);
      gl.uniform4f(resources.colour, red * alpha, green * alpha, blue * alpha, alpha);
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer);
      gl.enableVertexAttribArray(resources.position);
      gl.vertexAttribPointer(resources.position, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, edges.length / 2);
    },
    dispose(): void {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      if (resources !== null && !gl.isContextLost()) {
        gl.deleteBuffer(resources.buffer);
        gl.deleteProgram(resources.program);
      }
      resources = null;
    },
  };
}
