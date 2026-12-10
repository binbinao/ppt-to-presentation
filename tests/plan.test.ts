import { describe, test, expect } from "bun:test";
import {
  DEFAULT_TAIL_PAD_SEC,
  FPS,
  buildPlan,
  isReusableSegment,
  padFrames,
  scriptHash,
  segmentKey,
} from "../src/render/plan";
import type { Outline, Script } from "../src/schema";

const outline: Outline = {
  deck: { title: "D", slideCount: 2, fingerprint: "a1b2c3d4" },
  slides: [
    { slide: 1, title: "One", body: [], notes: "", image: "build/slides/slide-1.png" },
    { slide: 2, title: "Two", body: [], notes: "", image: "build/slides/slide-2.png" },
  ],
};

// Deliberately out of slide order: every plan function is field-driven.
const script: Script = {
  deck: { title: "D", slideCount: 2 },
  segments: [
    { slide: 2, narration: "那么，第二页讲的是结果。" },
    { slide: 1, narration: "先看第一页，开场。" },
  ],
};

describe("segmentKey", () => {
  test("is stable for the same voice and narration", () => {
    expect(segmentKey("zh-CN-YunyangNeural", "你好。")).toBe(segmentKey("zh-CN-YunyangNeural", "你好。"));
  });

  test("changes when the narration changes", () => {
    expect(segmentKey("v", "你好。")).not.toBe(segmentKey("v", "你好！"));
  });

  test("changes when the voice changes (same narration)", () => {
    expect(segmentKey("zh-CN-YunyangNeural", "你好。")).not.toBe(segmentKey("zh-CN-XiaoxiaoNeural", "你好。"));
  });

  test("cannot collide across the voice/narration boundary", () => {
    expect(segmentKey("a", "b\nc")).not.toBe(segmentKey("a\nb", "c"));
  });

  test("is a short hex digest", () => {
    expect(segmentKey("v", "n")).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("scriptHash", () => {
  test("ignores array order — only the slide field decides", () => {
    const reordered: Script = { ...script, segments: [...script.segments].reverse() };
    expect(scriptHash(reordered)).toBe(scriptHash(script));
  });

  test("changes when any narration changes", () => {
    const edited: Script = {
      ...script,
      segments: [{ ...script.segments[0]!, narration: "那么，第二页讲的是过程。" }, script.segments[1]!],
    };
    expect(scriptHash(edited)).not.toBe(scriptHash(script));
  });

  test("changes when a narration moves to another slide", () => {
    const swapped: Script = {
      ...script,
      segments: [
        { slide: 2, narration: "先看第一页，开场。" },
        { slide: 1, narration: "那么，第二页讲的是结果。" },
      ],
    };
    expect(scriptHash(swapped)).not.toBe(scriptHash(script));
  });
});

describe("padFrames", () => {
  test("converts the default tail pad to whole frames", () => {
    expect(padFrames(DEFAULT_TAIL_PAD_SEC, FPS)).toBe(12);
  });

  test("is zero when padding is disabled", () => {
    expect(padFrames(0, FPS)).toBe(0);
  });
});

describe("buildPlan", () => {
  const plan = buildPlan({ script, outline, voice: "zh-CN-YunyangNeural", durationsSec: [2.2, 2.1] });

  test("orders segments by slide field regardless of script order", () => {
    expect(plan.segments.map((s) => s.slide)).toEqual([1, 2]);
    expect(plan.segments[0]?.subtitle).toBe("先看第一页");
  });

  test("frames = ceil(duration * fps) + pad frames", () => {
    // 2.2s → 66 frames, 2.1s → 63 frames, +12 pad frames each.
    expect(plan.segments[0]?.frames).toBe(78);
    expect(plan.segments[1]?.frames).toBe(75);
  });

  test("startFrame accumulates and totalFrames is the sum", () => {
    expect(plan.segments[0]?.startFrame).toBe(0);
    expect(plan.segments[1]?.startFrame).toBe(78);
    expect(plan.totalFrames).toBe(153);
  });

  test("carries audio and image paths by slide field", () => {
    expect(plan.segments[1]?.audio).toBe("build/audio/segment-2.mp3");
    expect(plan.segments[1]?.image).toBe("build/slides/slide-2.png");
  });

  test("keys each segment by voice + narration", () => {
    expect(plan.segments[0]?.key).toBe(segmentKey("zh-CN-YunyangNeural", "先看第一页，开场。"));
  });

  test("records the provenance qa re-checks", () => {
    expect(plan.scriptHash).toBe(scriptHash(script));
    expect(plan.deckFingerprint).toBe("a1b2c3d4");
    expect(plan.slideCount).toBe(2);
  });

  test("defaults: fps, tail pad, subtitles on", () => {
    expect(plan.fps).toBe(FPS);
    expect(plan.tailPadSec).toBe(DEFAULT_TAIL_PAD_SEC);
    expect(plan.subtitles).toBe(true);
  });

  test("honours a custom tail pad and the subtitles flag", () => {
    const bare = buildPlan({ script, outline, voice: "v", durationsSec: [2.2, 2.1], tailPadSec: 0, subtitles: false });
    expect(bare.segments[0]?.frames).toBe(66);
    expect(bare.totalFrames).toBe(129);
    expect(bare.tailPadSec).toBe(0);
    expect(bare.subtitles).toBe(false);
  });

  test("a prefix of durations yields a partial plan that keeps slideCount", () => {
    const partial = buildPlan({ script, outline, voice: "v", durationsSec: [2.2] });
    expect(partial.segments.length).toBe(1);
    expect(partial.slideCount).toBe(2);
    expect(partial.totalFrames).toBe(78);
  });

  test("rejects more durations than segments", () => {
    expect(() => buildPlan({ script, outline, voice: "v", durationsSec: [1, 2, 3] })).toThrow(/count/);
  });

  test("rejects a non-positive probed duration", () => {
    expect(() => buildPlan({ script, outline, voice: "v", durationsSec: [2.2, 0] })).toThrow(/slide 2/);
  });

  test("throws when a slide has no page image", () => {
    const broken: Outline = { ...outline, slides: [outline.slides[0]!] };
    expect(() => buildPlan({ script, outline: broken, voice: "v", durationsSec: [2.2, 2.1] })).toThrow(/slide 2/);
  });
});

describe("isReusableSegment", () => {
  const base = { recordedKey: "k1", key: "k1", exists: true, sizeBytes: 137088, durationSec: 13.5 };

  test("reuses audio whose recorded key matches and that still probes", () => {
    expect(isReusableSegment(base)).toBe(true);
  });

  test("re-synthesizes when the key changed (narration or voice edited)", () => {
    expect(isReusableSegment({ ...base, key: "k2" })).toBe(false);
  });

  test("re-synthesizes when no key was recorded for that slide", () => {
    expect(isReusableSegment({ ...base, recordedKey: undefined })).toBe(false);
  });

  test("re-synthesizes a 0-byte file left by a dropped edge-tts stream", () => {
    expect(isReusableSegment({ ...base, sizeBytes: 0 })).toBe(false);
  });

  test("re-synthesizes an unplayable file", () => {
    expect(isReusableSegment({ ...base, durationSec: 0 })).toBe(false);
  });
});
