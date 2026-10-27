type Rgba = [number, number, number, number]; // each 0 to 1

const VISIBLE_GREY: Rgba = [0.6, 0.6, 0.6, 1];
const RGB_TEXT = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/;

// Reads the `rgb()` / `rgba()` text a browser gives for a computed colour. Anything else becomes a visible grey.
export function parseCssColour(text: string): Rgba {
  const match = RGB_TEXT.exec(text.trim());
  if (match === null) return VISIBLE_GREY;
  const alpha = match[4] === undefined ? 1 : match[5] === '%' ? Number(match[4]) / 100 : Number(match[4]);
  return [Number(match[1]) / 255, Number(match[2]) / 255, Number(match[3]) / 255, alpha];
}
