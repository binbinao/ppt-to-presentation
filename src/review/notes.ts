import { z } from "zod";
import { ReviewNoteSchema, type ReviewNote } from "../schema";

// Review notes persistence (backlog ⑥): the agent's self-review findings are
// written to build/review-notes.json and re-read by the next review run, so a
// finding can't be forgotten between rounds. Notes are graded by severity:
// unresolved blocker/major notes block review, nits only warn.

// The file is agent-written, so a typo must be reported rather than silently
// weakening the gate (e.g. severity "Major" would otherwise pass as a blocker
// by accident, or an unknown severity would slip through unchecked). Returns
// the problem lines instead of throwing, so review can list them in the same
// numbered list as every other gate.
export function parseReviewNotes(data: unknown): { notes: ReviewNote[]; problems: string[] } {
  const result = z.array(ReviewNoteSchema).safeParse(data);
  if (!result.success) {
    const detail = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    return { notes: [], problems: [`build/review-notes.json is invalid — ${detail}`] };
  }
  return { notes: result.data, problems: [] };
}

export type ReviewNoteResult = {
  problems: string[]; // unresolved blocker/major notes — block review
  warnings: string[]; // unresolved nits — advisory
};

export function checkReviewNotes(notes: ReviewNote[]): ReviewNoteResult {
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const note of notes) {
    if (note.resolved === true) continue;
    const line = `slide ${note.slide}: unresolved review note (${note.severity}) — ${note.issue}`;
    if (note.severity === "nit") warnings.push(line);
    else problems.push(line);
  }
  return { problems, warnings };
}
