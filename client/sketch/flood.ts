/** How different a pixel can be from where a fill starts and still be filled. */
const FILL_TOLERANCE = 90;

// Kept between fills: they're the size of the pad, and a sketch can have dozens of fills.
let stack = new Int32Array(0);
let seen = new Uint8Array(0);

/**
 * Fills the area around a point, and one pixel into its edge, so no pale fringe is left. `data` is
 * RGBA, and `color` is #rrggbb. Phones do this for whole sketches at once, so it's written for speed.
 */
export function floodFill(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  color: string
): void {
  const size = width * height;
  if (seen.length === size) seen.fill(0);
  else {
    stack = new Int32Array(size);
    seen = new Uint8Array(size);
  }
  const pixels = new Uint32Array(data.buffer, data.byteOffset, size);
  const start = y * width + x;
  const [r, g, b] = data.subarray(start * 4, start * 4 + 3);
  const from = pixels[start];
  // Written as bytes and read back as one number, so it's right whichever way round those go.
  const rgba = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const to = new Uint32Array(new Uint8Array([...rgba, 255]).buffer)[0];

  let count = 0;
  const visit = (p: number): void => {
    if (seen[p]) return;
    seen[p] = 1;
    const at = p * 4;
    if (
      pixels[p] === from ||
      Math.abs(data[at] - r) + Math.abs(data[at + 1] - g) + Math.abs(data[at + 2] - b) <
        FILL_TOLERANCE
    ) {
      stack[count++] = p;
    } else {
      pixels[p] = to;
    }
  };
  visit(start);
  while (count) {
    const p = stack[--count];
    pixels[p] = to;
    const column = p % width;
    if (column > 0) visit(p - 1);
    if (column < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p < size - width) visit(p + width);
  }
}
