import { createHash } from "node:crypto";
import type { Outline, Plan, Script } from "../schema";
import { sortSegmentsBySlide } from "./segments";
import { subtitleFromNarration } from "./subtitle";

// Frame rate of the composition. The plan carries it so Remotion, qa and the
// timeline math all read one number.
export const FPS = 30;

// Silence appended after every slide's narration, including the last one. It
// is an editing pause between pages, not a sync fix: a single composition
// has no per-segment rounding or AAC priming drift to absorb.
// Override with PPT2VID_TAIL_PAD; 0 disables it.
export const DEFAULT_TAIL_PAD_SEC = 0.4;

export const AUDIO_DIR = "build/audio";
export const PLAN_PATH = "build/plan.json";

const digest = (input: string): string => createHash("sha256").update(input).digest("hex").slice(0, 16);

// Cache key for one segment's audio: proves an mp3 was synthesized from this
// narration with this voice. The tuple encoding matters — a bare separator
// would let ("a", "b\nc") and ("a\nb", "c") hash the same.
export function segmentKey(voice: string, narration: string): string {
  return digest(JSON.stringify([voice, narration]));
}

// Identity of the script the plan was built from: the {slide, narration}
// pairs in slide order. Array order in script.json is irrelevant (the slide
// field is the contract), so re-ordering segments is not an edit; changing or
// moving any narration is.
export function scriptHash(script: Script): string {
  const pairs = [...script.segments].sort((a, b) => a.slide - b.slide).map((s) => [s.slide, s.narration]);
  return digest(JSON.stringify(pairs));
}

export function padFrames(tailPadSec: number, fps: number): number {
  return Math.round(tailPadSec * fps);
}

export type BuildPlanInput = {
  script: Script;
  outline: Outline;
  voice: string;
  // Probed audio length per segment in SLIDE order (the order TTS runs in).
  // A prefix while TTS is still running — the plan is rewritten after every
  // segment so an interrupted run keeps the keys that prove what is on disk.
  durationsSec: number[];
  tailPadSec?: number;
  subtitles?: boolean;
  audioDir?: string;
};

// Pure: the plan is a function of script + outline + voice + probed
// durations. Every segment is located by its slide field, never by index.
export function buildPlan(input: BuildPlanInput): Plan {
  const { script, outline, voice, durationsSec } = input;
  const tailPadSec = input.tailPadSec ?? DEFAULT_TAIL_PAD_SEC;
  const subtitles = input.subtitles ?? true;
  const audioDir = input.audioDir ?? AUDIO_DIR;
  const fps = FPS;

  const sorted = sortSegmentsBySlide(script).segments;
  if (durationsSec.length > sorted.length) {
    throw new Error(`duration count ${durationsSec.length} > segment count ${sorted.length}`);
  }

  const imageBySlide = new Map(outline.slides.map((s) => [s.slide, s.image]));
  const pad = padFrames(tailPadSec, fps);
  let cursor = 0;

  const segments = sorted.slice(0, durationsSec.length).map((seg, i) => {
    const durationSec = durationsSec[i]!;
    if (!(durationSec > 0)) {
      throw new Error(`slide ${seg.slide}: probed audio duration must be positive, got ${durationSec}`);
    }
    const image = imageBySlide.get(seg.slide);
    if (image === undefined) throw new Error(`slide ${seg.slide}: no page image in outline — re-run parse`);
    // ceil: never cut the narration short. The epsilon keeps a duration that
    // is an exact frame multiple (e.g. 4.1s * 30 = 123.00000000000001) from
    // costing a phantom extra frame.
    const frames = Math.ceil(durationSec * fps - 1e-9) + pad;
    const startFrame = cursor;
    cursor += frames;
    return {
      slide: seg.slide,
      key: segmentKey(voice, seg.narration),
      audio: `${audioDir}/segment-${seg.slide}.mp3`,
      image,
      subtitle: subtitleFromNarration(seg.narration),
      durationSec,
      frames,
      startFrame,
    };
  });

  return {
    scriptHash: scriptHash(script),
    deckFingerprint: outline.deck.fingerprint,
    fps,
    tailPadSec,
    subtitles,
    slideCount: script.deck.slideCount,
    totalFrames: cursor,
    segments,
  };
}

// An mp3 is reusable only if it exists, is non-empty, and ffprobe reads a
// positive duration. edge-tts WSS drops leave 0-byte files that MUST be
// re-synthesized.
export function isReusableAudio(f: { exists: boolean; sizeBytes: number; durationSec: number }): boolean {
  return f.exists && f.sizeBytes > 0 && f.durationSec > 0;
}

// Resume gate on top of the file check: the previous plan must have recorded
// this exact key for the slide. A missing recorded key (first run, --force,
// or a plan that no longer parses) means re-synthesize.
export function isReusableSegment(f: {
  recordedKey: string | undefined;
  key: string;
  exists: boolean;
  sizeBytes: number;
  durationSec: number;
}): boolean {
  return f.recordedKey === f.key && isReusableAudio(f);
}
