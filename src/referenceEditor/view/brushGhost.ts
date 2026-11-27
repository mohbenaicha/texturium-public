import type { InteractionState } from '../machine/interaction';
import type { Point } from '../model/geometry';
import { TOOL_TRAITS } from '../model/toolTraits';
import type { EditorSettings } from '../stroke/settings';
import { toImagePoint, type ViewTransform } from './viewMath';

/** The brush ghost: an outline of the exact brush footprint (diameter = size, centred on the pixel under the pointer), hidden while panning or with a tool that has no brush. */
export function paintBrushGhost(element: HTMLElement, view: ViewTransform, pointer: Point | null, settings: EditorSettings, interaction: InteractionState): void {
  const { tool, brushSize } = settings;
  if (pointer === null || !TOOL_TRAITS[tool].usesBrushSize ||interaction.s === 'panning' || (interaction.s === 'idle' && interaction.spaceHeld)) { element.hidden = true; return; }
  const image = toImagePoint(view, pointer);
  const diameter = brushSize * view.scale;
  const x = view.x + (Math.floor(image.x) + 0.5) * view.scale - diameter / 2;
  const y = view.y + (Math.floor(image.y) + 0.5) * view.scale - diameter / 2;
  element.hidden = false;
  element.style.width = element.style.height = `${diameter}px`;
  element.style.transform = `translate(${x}px, ${y}px)`;
}
