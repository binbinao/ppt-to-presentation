// Duration band check: turns SKILL.md's "20–60s" guidance into a machine
// checkable warning. Warning-level, not a hard gate — an information-dense
// slide may legitimately need longer, and the orchestrating agent judges.

export function durationBand(durationSec: number): string | null {
  if (durationSec < 5) return `under 5s — narration is likely too thin for the slide`;
  if (durationSec > 90) return `over 90s — narration is likely too long; consider trimming`;
  return null;
}

// Shared by draft and review (src/band.ts, not src/review/, so draft doesn't
// reach upward into step 3): one warning line per segment whose durationSec is
// already filled in (render backfills it) and falls outside the band.
export function durationBandWarnings(
  segments: Array<{ slide: number; durationSec?: number }>,
): string[] {
  const warnings: string[] = [];
  for (const seg of segments) {
    if (seg.durationSec === undefined) continue;
    const reason = durationBand(seg.durationSec);
    if (reason) warnings.push(`slide ${seg.slide}: durationSec ${seg.durationSec.toFixed(1)}s — ${reason}`);
  }
  return warnings;
}
