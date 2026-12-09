import { describe, test, expect } from "bun:test";
import { durationBand, durationBandWarnings } from "../src/band";
import { checkDeckFingerprint } from "../src/parse/fingerprint";

describe("durationBand", () => {
  test("warns when a segment is under 5 seconds", () => {
    expect(durationBand(3)).toMatch(/under 5s/i);
  });

  test("warns when a segment exceeds 90 seconds", () => {
    expect(durationBand(95)).toMatch(/over 90s/i);
  });

  test("accepts the healthy band", () => {
    expect(durationBand(30)).toBeNull();
    expect(durationBand(5)).toBeNull();
    expect(durationBand(90)).toBeNull();
  });
});

describe("durationBandWarnings", () => {
  test("warns for a segment whose durationSec falls outside the band", () => {
    expect(
      durationBandWarnings([
        { slide: 4, durationSec: 3.2 },
        { slide: 9, durationSec: 96 },
      ]),
    ).toEqual([
      "slide 4: durationSec 3.2s — under 5s — narration is likely too thin for the slide",
      "slide 9: durationSec 96.0s — over 90s — narration is likely too long; consider trimming",
    ]);
  });

  test("stays silent on healthy and on not-yet-measured segments", () => {
    expect(
      durationBandWarnings([
        { slide: 1, durationSec: 30 },
        { slide: 2 },
      ]),
    ).toEqual([]);
  });
});

describe("checkDeckFingerprint", () => {
  const hash = "a1b2c3d4";

  test("passes when fingerprints match", () => {
    expect(checkDeckFingerprint(hash, hash)).toEqual([]);
  });

  test("passes when outline has no fingerprint yet (pre-upgrade decks)", () => {
    expect(checkDeckFingerprint(undefined, hash)).toEqual([]);
  });

  test("fails on mismatched fingerprint (deck changed, script stale)", () => {
    const problems = checkDeckFingerprint(hash, "deadbeef");
    expect(problems.length).toBe(1);
    expect(problems[0]).toMatch(/fingerprint|re-run parse/i);
  });
});
