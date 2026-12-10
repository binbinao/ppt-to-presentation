import type { Script } from "../schema";

// Alignment invariant (spec): segments align to slides by the `slide` field,
// never array order. Render sorts by slide so output order is deterministic
// regardless of how the agent wrote script.json (SKILL.md documents this
// normalization). Pure function — returns a new script.
export function sortSegmentsBySlide(script: Script): Script {
  const segments = [...script.segments].sort((a, b) => a.slide - b.slide);
  return { ...script, segments };
}
