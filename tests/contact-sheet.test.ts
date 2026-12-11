import { describe, test, expect } from "bun:test";
import { contactSheetFilter, SHEET_COLS, TILE_HEIGHT, TILE_WIDTH } from "../src/qa/contact-sheet";

describe("contactSheetFilter", () => {
  test("never uses drawtext (absent from ffmpeg builds without freetype)", () => {
    const filter = contactSheetFilter([1, 2, 3, 4, 5]);
    expect(filter).not.toContain("drawtext");
    expect(filter).toContain("drawbox");
  });

  test("scales every frame to the tile size and labels it with its slide number", () => {
    const filter = contactSheetFilter([1, 2]);
    expect(filter).toContain(`[0:v]scale=${TILE_WIDTH}:${TILE_HEIGHT}`);
    expect(filter).toContain(`[1:v]scale=${TILE_WIDTH}:${TILE_HEIGHT}`);
    // Label box + segments for "P1" and "P2".
    const boxes = filter.match(/drawbox/g) ?? [];
    expect(boxes.length).toBeGreaterThanOrEqual(2 * 2);
  });

  test("pads a short last row with one independent black tile per empty cell", () => {
    const filter = contactSheetFilter([1, 2]);
    const fillers = filter.match(/color=c=black:s=\d+x\d+:d=1/g) ?? [];
    expect(fillers.length).toBe(SHEET_COLS - 2);
    expect(filter).toContain(`hstack=inputs=${SHEET_COLS}`);
  });

  test("a single row skips vstack (it needs at least two inputs)", () => {
    const filter = contactSheetFilter([1, 2]);
    expect(filter).not.toContain("vstack");
    expect(filter.endsWith("[r0]null[out]")).toBe(true);
  });

  test("multiple rows stack vertically", () => {
    const filter = contactSheetFilter([1, 2, 3, 4, 5]);
    expect(filter).toContain("vstack=inputs=2");
    expect(filter).toContain("[r0][r1]vstack");
  });

  test("a full grid needs no filler", () => {
    const filter = contactSheetFilter([1, 2, 3, 4]);
    expect(filter).not.toContain("color=c=black");
  });

  test("every input frame is consumed exactly once", () => {
    for (const n of [1, 2, 3, 4, 5, 8, 9]) {
      const slides = Array.from({ length: n }, (_, i) => i + 1);
      const filter = contactSheetFilter(slides);
      for (let i = 0; i < n; i++) {
        expect(filter).toContain(`[${i}:v]`);
        // Each labelled chain is produced once and consumed once.
        expect((filter.match(new RegExp(`\\[v${i}\\]`, "g")) ?? []).length).toBe(2);
      }
      expect(filter).not.toContain(`[${n}:v]`);
    }
  });

  test("labels multi-digit slide numbers", () => {
    const oneDigit = (contactSheetFilter([7]).match(/drawbox/g) ?? []).length;
    const twoDigit = (contactSheetFilter([12]).match(/drawbox/g) ?? []).length;
    expect(twoDigit).toBeGreaterThan(oneDigit);
  });

  test("label geometry stays inside the tile", () => {
    const filter = contactSheetFilter([1]);
    const boxes = [...filter.matchAll(/drawbox=x=(\d+):y=(\d+):w=(\d+):h=(\d+)/g)];
    expect(boxes.length).toBeGreaterThan(0);
    for (const m of boxes) {
      const x = Number(m[1]);
      const y = Number(m[2]);
      const w = Number(m[3]);
      const h = Number(m[4]);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(TILE_WIDTH);
      expect(y + h).toBeLessThanOrEqual(TILE_HEIGHT);
    }
  });

  test("rejects an empty frame list", () => {
    expect(() => contactSheetFilter([])).toThrow();
  });
});
