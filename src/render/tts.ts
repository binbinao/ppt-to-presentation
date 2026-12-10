import { mkdir, rename, writeFile } from "node:fs/promises";
import { $ } from "bun";
import { validateOutline, validatePlan } from "../schema";
import type { Outline, Plan, Script } from "../schema";
import { selectVoice, type DeckPalette } from "./voice";
import { sampleDeckPalette } from "./palette";
import {
  AUDIO_DIR,
  PLAN_PATH,
  buildPlan,
  isReusableSegment,
  segmentKey,
} from "./plan";

export async function resolveVoice(deckTitle: string, sampleText?: string): Promise<{ voice: string; reason: string; palette?: DeckPalette }> {
  let palette: DeckPalette | undefined;
  try {
    const outline = validateOutline(await Bun.file("build/outline.json").json());
    palette = await sampleDeckPalette(outline.slides.map((s) => s.image));
  } catch { /* no outline yet (e.g. unit context) — fall back to text cues */ }
  const r = selectVoice({ deckTitle, sampleText, envVoice: process.env.PPT2VID_VOICE, palette });
  return { voice: r.voice, reason: r.reason, palette: r.palette };
}

export async function probeDurationSec(path: string): Promise<number> {
  const res = await $`ffprobe -v error -show_entries format=duration -of csv=p=0 ${path}`.quiet();
  const out = typeof res.text === "string" ? res.text : res.stdout.toString();
  const d = Number.parseFloat(out.toString().trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`ffprobe could not read duration for ${path}`);
  return d;
}

// Measured speech rate for zh-CN neural voices: ~4.5 chars/sec (62 chars → 13.5s).
const CHARS_PER_SECOND = 4.5;
// Below this char count the rate estimate is too noisy to sanity-check.
const MIN_CHARS_FOR_CHECK = 20;

// Post-synthesis completeness heuristic: a badly truncated stream still yields
// a "valid" ffprobe duration, so cross-check against the narration length.
// Returns a warning string, or null when plausible.
export function sanityCheckDuration(f: { narrationChars: number; durationSec: number }): string | null {
  if (f.narrationChars < MIN_CHARS_FOR_CHECK) return null;
  const expected = f.narrationChars / CHARS_PER_SECOND;
  if (f.durationSec < expected * 0.6) {
    return `audio ${f.durationSec.toFixed(1)}s is much shorter than expected ~${expected.toFixed(1)}s for ${f.narrationChars} chars — likely truncated; re-run render to re-synthesize`;
  }
  if (f.durationSec > expected * 2) {
    return `audio ${f.durationSec.toFixed(1)}s is much longer than expected ~${expected.toFixed(1)}s for ${f.narrationChars} chars — check narration content`;
  }
  return null;
}

// Synthesize narration audio per segment via edge-tts CLI, probing durations
// and recording them in build/plan.json. edge-tts uses a WSS stream that
// occasionally drops mid-transfer and leaves a 0-byte file; retry each segment
// a few times and verify a playable duration instead of letting one flaky
// connection abort the whole render.
async function synthesizeSegment(voice: string, text: string, out: string): Promise<number> {
  const attempts = 4;
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    await $`edge-tts --voice ${voice} --text ${text} --write-media ${out}`.quiet().nothrow();
    try {
      const d = await probeDurationSec(out);
      if (d > 0) return d;
    } catch (e) {
      lastErr = e;
    }
    // Brief backoff before retrying the WSS connection.
    await Bun.sleep(800 * i);
  }
  throw new Error(`edge-tts failed for ${out} after ${attempts} attempts: ${lastErr instanceof Error ? lastErr.message : lastErr}`);
}

// Keys recorded by the previous run, by slide. A missing or unparsable plan
// yields no keys, so every segment is re-synthesized — the safe direction.
async function loadRecordedKeys(planPath: string): Promise<Map<number, string>> {
  try {
    const plan = validatePlan(await Bun.file(planPath).json());
    return new Map(plan.segments.map((s) => [s.slide, s.key]));
  } catch {
    return new Map();
  }
}

// Write-then-rename: a crash mid-write must never leave a half-written plan
// that no longer proves which narration produced the mp3s on disk.
async function writePlanAtomically(planPath: string, plan: Plan): Promise<void> {
  const tmp = `${planPath}.tmp`;
  await writeFile(tmp, JSON.stringify(plan, null, 2) + "\n");
  await rename(tmp, planPath);
}

export type SynthesizeOptions = {
  script: Script;
  outline: Outline;
  planPath?: string;
  audioDir?: string;
  // Ignore recorded keys: re-synthesize every segment.
  force?: boolean;
  tailPadSec?: number;
  subtitles?: boolean;
};

// Step 4a: TTS with resume. A segment is reused only when the previous plan
// recorded this exact key (voice + narration) for its slide AND the mp3 on
// disk is playable. The plan is rewritten after EVERY segment — a partial
// plan is valid — so an interrupted run keeps the evidence needed to resume.
// script.json is never written: durations live in the plan, and the script
// stays the pure LLM artifact it was reviewed as.
export async function synthesizeAll(opts: SynthesizeOptions): Promise<{ script: Script; plan: Plan }> {
  const { script, outline } = opts;
  const planPath = opts.planPath ?? PLAN_PATH;
  const audioDir = opts.audioDir ?? AUDIO_DIR;
  const force = opts.force ?? false;
  await mkdir(audioDir, { recursive: true });

  const { voice, reason } = await resolveVoice(script.deck.title, script.segments[0]?.narration ?? "");
  console.log(`[tts] voice=${voice} — ${reason}`);

  const recordedKeys = force ? new Map<number, string>() : await loadRecordedKeys(planPath);
  const sorted = [...script.segments].sort((a, b) => a.slide - b.slide);
  const durationsSec: number[] = [];
  let plan: Plan | undefined;

  for (const seg of sorted) {
    const out = `${audioDir}/segment-${seg.slide}.mp3`;
    const key = segmentKey(voice, seg.narration);

    // Idempotent resume: reuse only when the previous plan proves this mp3
    // was synthesized from this narration with this voice.
    let reusable = false;
    const f = Bun.file(out);
    if (await f.exists()) {
      try {
        const d = await probeDurationSec(out);
        reusable = isReusableSegment({
          recordedKey: recordedKeys.get(seg.slide),
          key,
          exists: true,
          sizeBytes: f.size,
          durationSec: d,
        });
        if (reusable) {
          durationsSec.push(d);
          console.log(`[tts] slide ${seg.slide}: reusing existing ${out} (${d.toFixed(1)}s)`);
        }
      } catch { /* unplayable — fall through to re-synthesis */ }
    }

    if (!reusable) {
      const d = await synthesizeSegment(voice, seg.narration, out);
      const warning = sanityCheckDuration({ narrationChars: Array.from(seg.narration).length, durationSec: d });
      if (warning) console.warn(`[tts] slide ${seg.slide}: ${warning}`);
      durationsSec.push(d);
    }

    plan = buildPlan({
      script,
      outline,
      voice,
      durationsSec,
      tailPadSec: opts.tailPadSec,
      subtitles: opts.subtitles,
      audioDir,
    });
    await writePlanAtomically(planPath, plan);
  }

  if (!plan) throw new Error("script has no segments — nothing to synthesize");
  return { script, plan };
}
