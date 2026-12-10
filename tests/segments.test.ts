import { describe, test, expect } from "bun:test";
import { sortSegmentsBySlide } from "../src/render/segments";
import type { Script } from "../src/schema";

describe("sortSegmentsBySlide", () => {
  test("sorts segments by slide field ascending", () => {
    const script: Script = {
      deck: { title: "D", slideCount: 3 },
      segments: [
        { slide: 3, narration: "c" },
        { slide: 1, narration: "a" },
        { slide: 2, narration: "b" },
      ],
    };
    const sorted = sortSegmentsBySlide(script);
    expect(sorted.segments.map((s) => s.slide)).toEqual([1, 2, 3]);
    expect(sorted.segments[0]?.narration).toBe("a");
  });

  test("does not mutate the input script", () => {
    const script: Script = {
      deck: { title: "D", slideCount: 2 },
      segments: [{ slide: 2, narration: "b" }, { slide: 1, narration: "a" }],
    };
    sortSegmentsBySlide(script);
    expect(script.segments[0]?.slide).toBe(2);
  });
});
