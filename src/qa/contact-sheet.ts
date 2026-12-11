// Contact-sheet filter graph: one QA frame per slide, tiled into a single image
// for the agent to eyeball.
//
// Page labels are drawn with `drawbox` (a 7-segment "P<n>"), never `drawtext`:
// `drawtext` needs freetype/fontconfig, which many ffmpeg builds (Homebrew's
// default bottle on macOS included) ship without, and the whole contact sheet
// then fails. Pure string builder, no process spawning, so it is unit-testable.

export const TILE_WIDTH = 480;
export const TILE_HEIGHT = 270;
export const SHEET_COLS = 4;

const UNIT = 4; // pixel size of one segment cell
const LABEL_X = 8;
const LABEL_Y = 8;

// Segment layout, each segment a [x, y, w, h] rectangle in segment cells
// (3 wide × 5 high).
const SEGMENTS: Record<string, Array<[number, number, number, number]>> = {
  a: [[0, 0, 3, 1]],
  b: [[2, 0, 1, 3]],
  c: [[2, 2, 1, 3]],
  d: [[0, 4, 3, 1]],
  e: [[0, 2, 1, 3]],
  f: [[0, 0, 1, 3]],
  g: [[0, 2, 3, 1]],
};

const GLYPHS: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abged",
  "3": "abgcd",
  "4": "fgbc",
  "5": "afgcd",
  "6": "afgedc",
  "7": "abc",
  "8": "abcdefg",
  "9": "abcdfg",
  P: "abfge",
};

const CELL_W = 3 * UNIT;
const CELL_H = 5 * UNIT;
const CELL_GAP = UNIT;
const PAD = UNIT;

function labelBoxes(slide: number): string[] {
  const text = `P${slide}`;
  const width = text.length * CELL_W + (text.length - 1) * CELL_GAP;
  const boxes = [
    `drawbox=x=${LABEL_X - PAD}:y=${LABEL_Y - PAD}:w=${width + 2 * PAD}:h=${CELL_H + 2 * PAD}:color=black@0.6:t=fill`,
  ];
  [...text].forEach((ch, i) => {
    const ox = LABEL_X + i * (CELL_W + CELL_GAP);
    for (const seg of GLYPHS[ch] ?? []) {
      for (const [cx, cy, cw, chh] of SEGMENTS[seg] ?? []) {
        boxes.push(
          `drawbox=x=${ox + cx * UNIT}:y=${LABEL_Y + cy * UNIT}:w=${cw * UNIT}:h=${chh * UNIT}:color=yellow@1:t=fill`,
        );
      }
    }
  });
  return boxes;
}

/**
 * Build the `-filter_complex` graph that tiles `slides.length` input frames
 * (input `i` is the frame for `slides[i]`) into one `[out]` image. Empty cells
 * of a short last row are filled with independent black tiles — a filter label
 * can't be consumed twice.
 */
export function contactSheetFilter(slides: number[]): string {
  const n = slides.length;
  if (n === 0) throw new Error("contact sheet needs at least one frame");
  const rows = Math.ceil(n / SHEET_COLS);

  const chains: string[] = [];
  for (let i = 0; i < n; i++) {
    chains.push(
      `[${i}:v]scale=${TILE_WIDTH}:${TILE_HEIGHT},${labelBoxes(slides[i]!).join(",")}[v${i}]`,
    );
  }

  const stacks: string[] = [];
  for (let r = 0; r < rows; r++) {
    const inputs: string[] = [];
    for (let c = 0; c < SHEET_COLS; c++) {
      const idx = r * SHEET_COLS + c;
      if (idx < n) inputs.push(`[v${idx}]`);
      else {
        const filler = `b${r}_${c}`;
        chains.push(`color=c=black:s=${TILE_WIDTH}x${TILE_HEIGHT}:d=1[${filler}]`);
        inputs.push(`[${filler}]`);
      }
    }
    stacks.push(`${inputs.join("")}hstack=inputs=${SHEET_COLS}[r${r}]`);
  }

  // vstack needs at least two inputs; a single row passes straight through.
  const tail =
    rows === 1
      ? `[r0]null[out]`
      : `${stacks.map((_, r) => `[r${r}]`).join("")}vstack=inputs=${rows}[out]`;
  return [...chains, ...stacks, tail].join(";");
}
