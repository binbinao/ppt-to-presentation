import { describe, test, expect } from "bun:test";
import { validateOutline, validateScript, validatePlan } from "../src/schema";

const validOutline = {
  deck: { title: "Demo Deck", slideCount: 2 },
  slides: [
    { slide: 1, title: "Intro", body: ["point a"], notes: "hello", image: "build/slides/slide-1.png" },
    { slide: 2, title: "End", body: [], notes: "", image: "build/slides/slide-2.png" },
  ],
};

const validScript = {
  deck: { title: "Demo Deck", slideCount: 2 },
  segments: [
    { slide: 1, narration: "Welcome to the demo." },
    { slide: 2, narration: "Thanks for watching." },
  ],
};

const validPlan = {
  scriptHash: "0123456789abcdef",
  deckFingerprint: "a1b2c3d4",
  fps: 30,
  tailPadSec: 0.4,
  subtitles: true,
  slideCount: 2,
  totalFrames: 150,
  segments: [
    {
      slide: 1,
      key: "1111111111111111",
      audio: "build/audio/segment-1.mp3",
      image: "build/slides/slide-1.png",
      subtitle: "Welcome to the demo",
      durationSec: 2.2,
      frames: 78,
      startFrame: 0,
    },
    {
      slide: 2,
      key: "2222222222222222",
      audio: "build/audio/segment-2.mp3",
      image: "build/slides/slide-2.png",
      subtitle: "Thanks for watching",
      durationSec: 2.1,
      frames: 72,
      startFrame: 78,
    },
  ],
};

describe("schema", () => {
  test("accepts a valid outline", () => {
    expect(validateOutline(validOutline)).toEqual(validOutline);
  });

  test("rejects outline with 0-based slide numbers", () => {
    const bad = { ...validOutline, slides: [{ ...validOutline.slides[0], slide: 0 }] };
    expect(() => validateOutline(bad)).toThrow(/slide/);
  });

  test("accepts a valid script", () => {
    expect(validateScript(validScript)).toEqual(validScript);
  });

  // durationSec left script.json for build/plan.json (render-owned). Old
  // script files still carry it; zod strips unknown keys, so they keep parsing.
  test("drops a legacy durationSec instead of rejecting the script", () => {
    const legacy = {
      deck: { title: "Demo Deck", slideCount: 1 },
      segments: [{ slide: 1, narration: "Welcome to the demo.", durationSec: 4.2 }],
    };
    const parsed = validateScript(legacy);
    expect("durationSec" in parsed.segments[0]!).toBe(false);
  });
});

describe("PlanSchema", () => {
  test("accepts a consistent plan", () => {
    expect(validatePlan(validPlan)).toEqual(validPlan);
  });

  test("rejects totalFrames that is not the sum of segment frames", () => {
    expect(() => validatePlan({ ...validPlan, totalFrames: 149 })).toThrow(/totalFrames/);
  });

  test("rejects a startFrame that does not continue the previous segment", () => {
    const segments = validPlan.segments.map((s, i) => (i === 1 ? { ...s, startFrame: 77 } : s));
    expect(() => validatePlan({ ...validPlan, segments })).toThrow(/startFrame/);
  });

  test("rejects a missing slide (gap in 1..k)", () => {
    const segments = [validPlan.segments[1]!];
    expect(() => validatePlan({ ...validPlan, segments, totalFrames: 72 })).toThrow(/slide/);
  });

  test("rejects a duplicated slide", () => {
    const segments = [validPlan.segments[0]!, { ...validPlan.segments[1]!, slide: 1, startFrame: 78 }];
    expect(() => validatePlan({ ...validPlan, segments })).toThrow(/slide/);
  });

  test("accepts a partial plan (TTS interrupted mid-run)", () => {
    const partial = { ...validPlan, segments: [validPlan.segments[0]!], totalFrames: 78 };
    expect(validatePlan(partial).segments.length).toBe(1);
  });

  test("rejects a non-positive segment duration", () => {
    const segments = [{ ...validPlan.segments[0]!, durationSec: 0 }, validPlan.segments[1]!];
    expect(() => validatePlan({ ...validPlan, segments })).toThrow(/durationSec/);
  });
});
