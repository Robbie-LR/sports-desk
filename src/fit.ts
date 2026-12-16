// Text sizes that fit. Names differ a lot in width ("TCU", "MONM") and the Car Thing's font is
// wider than the one on a PC, so the app measures them on the screen it runs on.

const known = new Map<string, number>();
let pen: CanvasRenderingContext2D | null = null;

// The width of a text at a font size of 1px.
export function textWidth(text: string, bold = true): number {
  const key = `${bold ? 700 : 400} ${text}`;
  let width = known.get(key);
  if (width === undefined) {
    if (!pen) pen = document.createElement("canvas").getContext("2d")!;
    pen.font = `${bold ? 700 : 400} 100px ${getComputedStyle(document.body).fontFamily}`;
    width = pen.measureText(text).width / 100;
    known.set(key, width);
  }
  return width;
}

// The largest size, up to `max`, at which a bold text fits in `room` pixels.
export const fitSize = (text: string, room: number, max: number) => Math.min(max, Math.floor(room / (textWidth(text) || 1)));