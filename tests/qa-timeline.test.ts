import { describe, test, expect } from "bun:test";
import { avProblems, segmentWindows, stalenessProblems } from "../src/qa/timeline";
import type { Plan } from "../src/schema";

const plan: Plan = {
  scriptHash: "aaaa0000aaaa0000",
  deckFingerprint: "a1b2c3d4",
  fps: 30,
  tailPadSec: 0.4,
  subtitles: true,
  slideCount: 2,
  totalFrames: 153,
  segments: [
    {
      slide: 1,
      key: "k1",
      audio: "build/audio/segment-1.mp3",
      image: "build/slides/slide-1.png",
      subtitle: "先看第一页",
      durationSec: 2.2,
      frames: 78,
      startFrame: 0,
    },
    {
      slide: 2,
      key: "k2",
      audio: "build/audio/segment-2.mp3",
      image: "build/slides/slide-2.png",
      subtitle: "那么第二页",
      durationSec: 2.1,
      frames: 75,
      startFrame: 78,
    },
  ],
};

describe("segmentWindows", () => {
  test("derives each window from the frame timeline, not from narration length", () => {
    expect(segmentWindows(plan)).toEqual([
      { slide: 1, startSec: 0, endSec: 2.6, durationSec: 2.6 },
      { slide: 2, startSec: 2.6, endSec: 5.1, durationSec: 2.5 },
    ]);
  });

  test("the last window ends at totalFrames / fps", () => {
    const w = segmentWindows(plan);
    expect(w[w.length - 1]!.endSec).toBeCloseTo(plan.totalFrames / plan.fps, 10);
  });
});

describe("avProblems", () => {
  const expectedSec = plan.totalFrames / plan.fps; // 5.1

  test("passes when video, audio and timeline agree within 0.1s", () => {
    expect(avProblems({ videoDurationSec: 5.14, audioDurationSec: 5.1, expectedSec })).toEqual([]);
  });

  test("tolerates exactly the 0.1s boundary", () => {
    expect(avProblems({ videoDurationSec: expectedSec + 0.1, audioDurationSec: expectedSec, expectedSec })).toEqual([]);
  });

  test("flags drift beyond 0.1s between the video and the planned timeline", () => {
    const problems = avProblems({ videoDurationSec: expectedSec + 0.2, audioDurationSec: expectedSec + 0.2, expectedSec });
    expect(problems.length).toBe(1);
    expect(problems[0]).toMatch(/漂移/);
  });

  test("flags a missing audio stream", () => {
    expect(avProblems({ videoDurationSec: expectedSec, audioDurationSec: null, expectedSec })).toEqual(["缺少音轨"]);
  });

  test("flags an audio stream shorter than the video beyond 0.1s", () => {
    const problems = avProblems({ videoDurationSec: expectedSec, audioDurationSec: expectedSec - 0.3, expectedSec });
    expect(problems.length).toBe(1);
    expect(problems[0]).toMatch(/音轨覆盖不足/);
  });
});

describe("stalenessProblems", () => {
  const fresh = { planScriptHash: plan.scriptHash, planDeckFingerprint: plan.deckFingerprint, scriptHash: plan.scriptHash, deckFingerprint: plan.deckFingerprint };

  test("passes when the plan was built from the current script and deck", () => {
    expect(stalenessProblems(fresh)).toEqual([]);
  });

  test("fails when script.json changed after render", () => {
    const problems = stalenessProblems({ ...fresh, scriptHash: "bbbb1111bbbb1111" });
    expect(problems.length).toBe(1);
    expect(problems[0]).toMatch(/过期|re-run render/i);
  });

  test("fails when the deck changed after render", () => {
    const problems = stalenessProblems({ ...fresh, deckFingerprint: "deadbeef" });
    expect(problems.length).toBe(1);
    expect(problems[0]).toMatch(/fingerprint/i);
  });

  test("fails when the plan has no fingerprint but the outline does (plan predates fingerprinting)", () => {
    const problems = stalenessProblems({ ...fresh, planDeckFingerprint: undefined });
    expect(problems.length).toBe(1);
    expect(problems[0]).toMatch(/fingerprint/i);
  });

  test("fails when the outline lost its fingerprint (deck re-parsed by an older parse)", () => {
    const problems = stalenessProblems({ ...fresh, deckFingerprint: undefined });
    expect(problems.length).toBe(1);
    expect(problems[0]).toMatch(/fingerprint/i);
  });

  test("passes when neither side has a fingerprint — nothing to compare", () => {
    expect(stalenessProblems({ ...fresh, planDeckFingerprint: undefined, deckFingerprint: undefined })).toEqual([]);
  });
});
