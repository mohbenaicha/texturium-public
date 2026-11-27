/** The pointer tools of the editor. */
export type ToolId = 'paint' | 'selectBrush' | 'selectRect';

/** What the machine and the stage need to know about a tool. */
export const TOOL_TRAITS: Record<ToolId, { usesBrushSize: boolean; makesSelection: boolean }> = {
  paint: { usesBrushSize: true, makesSelection: false },
  selectBrush: { usesBrushSize: true, makesSelection: true },
  selectRect: { usesBrushSize: false, makesSelection: true },
};
