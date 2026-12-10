import type { Plan } from "../schema";

// Post-render QA math, kept pure so the tolerance and the timeline can be
// tested without ffmpeg. QA reads the plan's frame timeline — the same
// numbers Remotion rendered from — instead of re-deriving windows from
// narration length.

// Single composition: video, audio and the planned timeline are produced by
// one encode, so anything beyond this is a real fault (a dropped audio
// segment, a truncated file), not rounding. The margin is encoding slack
// between mp4 container duration and frames/fps.
export const AV_TOLERANCE_SEC = 0.1;

const beyondTolerance = (diffSec: number): boolean => diffSec > AV_TOLERANCE_SEC + 1e-9;

export type SegmentWindow = { slide: number; startSec: number; endSec: number; durationSec: number };

export function segmentWindows(plan: Plan): SegmentWindow[] {
  return plan.segments.map((seg) => ({
    slide: seg.slide,
    startSec: seg.startFrame / plan.fps,
    endSec: (seg.startFrame + seg.frames) / plan.fps,
    durationSec: seg.frames / plan.fps,
  }));
}

export type AvInput = {
  videoDurationSec: number;
  audioDurationSec: number | null; // null = no audio stream
  expectedSec: number; // plan.totalFrames / plan.fps
};

export function avProblems(input: AvInput): string[] {
  const problems: string[] = [];
  const drift = Math.abs(input.videoDurationSec - input.expectedSec);
  if (beyondTolerance(drift)) {
    problems.push(
      `音画时长漂移 ${drift.toFixed(2)}s > ${AV_TOLERANCE_SEC}s（成片 ${input.videoDurationSec.toFixed(2)}s vs 时间轴 ${input.expectedSec.toFixed(2)}s）`,
    );
  }
  if (input.audioDurationSec === null) {
    problems.push("缺少音轨");
    return problems;
  }
  const gap = Math.abs(input.videoDurationSec - input.audioDurationSec);
  if (beyondTolerance(gap)) {
    problems.push(
      `音轨覆盖不足：视频 ${input.videoDurationSec.toFixed(2)}s vs 音频 ${input.audioDurationSec.toFixed(2)}s，差 ${gap.toFixed(2)}s`,
    );
  }
  return problems;
}

export type StalenessInput = {
  planScriptHash: string;
  planDeckFingerprint?: string;
  scriptHash: string; // of the script.json on disk now
  deckFingerprint?: string; // of the outline.json on disk now
};

// The video must have been rendered from the script and deck that are on
// disk now. On the deck axis, "differs" includes "one side has none": a plan
// without a fingerprint is from before fingerprinting (or was hand-made), so
// it cannot prove the film matches the deck now on disk. Only when neither
// side has one is there nothing to compare.
export function stalenessProblems(input: StalenessInput): string[] {
  const problems: string[] = [];
  if (input.planScriptHash !== input.scriptHash) {
    problems.push(
      `成片已过期：script.json 在 render 之后被修改（plan ${input.planScriptHash}, current ${input.scriptHash}）— re-run render`,
    );
  }
  const fp = (v: string | undefined): string => v ?? "none";
  if (fp(input.planDeckFingerprint) !== fp(input.deckFingerprint)) {
    problems.push(
      `成片已过期：deck fingerprint mismatch (plan ${fp(input.planDeckFingerprint)}, current ${fp(input.deckFingerprint)}) — the deck changed since render; re-run parse + draft + render`,
    );
  }
  return problems;
}
