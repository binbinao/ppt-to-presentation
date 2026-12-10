import { mkdir } from "node:fs/promises";
import { $ } from "bun";
import { synthesizeAll } from "./tts";
import { validateOutline, validateScript } from "../schema";
import { checkAlignment } from "../draft/align";
import { checkDeckFingerprint } from "../parse/fingerprint";
import { sortSegmentsBySlide } from "./segments";
import { publicAssetPath } from "./assets";
import { DEFAULT_TAIL_PAD_SEC, PLAN_PATH } from "./plan";
import { durationBandWarnings } from "../band";

// Print the tail of stderr from a failed Bun shell command — without this the
// only diagnostic is "Failed with exit code N" (.quiet() swallows output).
function printShellError(e: unknown, context: string): never {
  const err = e as { stderr?: Buffer | string; message?: string };
  const stderr = err?.stderr ? `\n${err.stderr.toString().trim().split("\n").slice(-15).join("\n")}` : "";
  console.error(`${context} failed: ${err?.message ?? e}${stderr}`);
  process.exit(1);
}

// Render pipeline (spec step 4): TTS (resumable) → one Remotion render.
// Remotion serves ./public via staticFile; sync the plan's assets there first.
async function syncPublicAssets(paths: string[]): Promise<void> {
  for (const rel of paths) {
    const dest = publicAssetPath(rel);
    await mkdir(dest.replace(/\/[^/]*$/, ""), { recursive: true });
    await Bun.write(dest, Bun.file(rel));
  }
}

// PPT2VID_TAIL_PAD overrides the editing pause between pages; 0 disables it.
function resolveTailPadSec(): number {
  const raw = process.env.PPT2VID_TAIL_PAD;
  if (raw === undefined || raw === "") return DEFAULT_TAIL_PAD_SEC;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    console.error(`PPT2VID_TAIL_PAD must be a non-negative number of seconds, got "${raw}"`);
    process.exit(1);
  }
  return n;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const scriptPath = args.find((a) => !a.startsWith("--")) ?? "build/script.json";

  const script = validateScript(await Bun.file(scriptPath).json());
  const outline = validateOutline(await Bun.file("build/outline.json").json());

  // Alignment gate at the render entry too (review can be bypassed).
  const alignmentProblems = checkAlignment(outline, script);
  if (alignmentProblems.length > 0) {
    console.error(`render aborted — alignment invariant violated:\n${alignmentProblems.map((p) => `- ${p}`).join("\n")}`);
    process.exit(1);
  }

  // Deck fingerprint: same gate review runs, repeated here so a bypassed
  // review can't pair narration with page images from a different deck.
  const fingerprintFile = Bun.file("build/deck-fingerprint.txt");
  if (await fingerprintFile.exists()) {
    const fingerprintProblems = checkDeckFingerprint(outline.deck.fingerprint, (await fingerprintFile.text()).trim());
    if (fingerprintProblems.length > 0) {
      console.error(`render aborted — deck fingerprint mismatch:\n${fingerprintProblems.map((p) => `- ${p}`).join("\n")}`);
      process.exit(1);
    }
  }

  const sorted = sortSegmentsBySlide(script);
  const { plan } = await synthesizeAll({
    script: sorted,
    outline,
    force,
    tailPadSec: resolveTailPadSec(),
    // PPT2VID_SUBTITLES=0 burns no caption bar — clean page images only.
    subtitles: process.env.PPT2VID_SUBTITLES !== "0",
  });

  // Duration band — advisory only, now that the durations are known.
  for (const w of durationBandWarnings(plan.segments)) console.warn(`[band] ${w}`);

  await mkdir("output", { recursive: true });
  await syncPublicAssets(plan.segments.flatMap((s) => [s.audio, s.image]));

  // This machine: webpack bundler hangs, remotion.config.ts breaks CLI startup,
  // and the bundled headless shell renderer hangs — hence --rspack, no config
  // file, and the system Chrome executable. Flags are default-safe elsewhere.
  //
  // Pass an ARRAY, not a space-joined string: Bun's shell interpolates a
  // string as ONE argv entry, so `${flags.join(" ")}` would hand remotion a
  // single "--rspack --overwrite …" argument and silently drop every flag.
  const remotionFlags = [
    "--rspack",
    `--browser-executable=${process.env.REMOTION_BROWSER ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}`,
    "--chrome-mode=chrome-for-testing",
    "--image-format=jpeg",
    "--overwrite",
    "--timeout=120000",
    // The CLI reads a props value that names an existing file as JSON.
    `--props=${PLAN_PATH}`,
  ];

  try {
    await $`bunx remotion render src/render/remotion/index.ts deck output/video.mp4 ${remotionFlags}`.quiet();
  } catch (e) {
    printShellError(e, "remotion render");
  }
  console.log(`output/video.mp4 rendered (${plan.segments.length} slides, ${plan.totalFrames} frames)`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
