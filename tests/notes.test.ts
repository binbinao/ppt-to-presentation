import { describe, test, expect } from "bun:test";
import { checkReviewNotes, parseReviewNotes } from "../src/review/notes";

describe("parseReviewNotes", () => {
  test("accepts a well-formed notes array", () => {
    expect(parseReviewNotes([{ slide: 3, issue: "数字 37% 未口语化", severity: "major" }])).toEqual({
      notes: [{ slide: 3, issue: "数字 37% 未口语化", severity: "major" }],
      problems: [],
    });
  });

  test("reports a mistyped severity instead of letting it slip past the gate", () => {
    const result = parseReviewNotes([{ slide: 3, issue: "x", severity: "Major" }]);
    expect(result.notes).toEqual([]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toStartWith("build/review-notes.json is invalid —");
    expect(result.problems[0]).toContain("0.severity");
  });

  test("reports a non-array payload", () => {
    const result = parseReviewNotes({ slide: 3 });
    expect(result.notes).toEqual([]);
    expect(result.problems).toHaveLength(1);
  });
});

describe("checkReviewNotes", () => {
  test("blocks on an unresolved major note", () => {
    const result = checkReviewNotes([
      { slide: 3, issue: "数字 37% 未口语化", severity: "major" },
    ]);
    expect(result.problems).toEqual([
      "slide 3: unresolved review note (major) — 数字 37% 未口语化",
    ]);
    expect(result.warnings).toEqual([]);
  });

  test("warns without blocking on an unresolved nit", () => {
    const result = checkReviewNotes([
      { slide: 7, issue: "这句可以更短", severity: "nit" },
    ]);
    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([
      "slide 7: unresolved review note (nit) — 这句可以更短",
    ]);
  });

  test("ignores a note the agent marked resolved", () => {
    const result = checkReviewNotes([
      { slide: 3, issue: "数字 37% 未口语化", severity: "major", resolved: true },
      { slide: 7, issue: "这句可以更短", severity: "nit", resolved: true },
    ]);
    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  test("separates blockers from nits in one round of notes", () => {
    const result = checkReviewNotes([
      { slide: 1, issue: "编造了 120% 这个数", severity: "blocker" },
      { slide: 5, issue: "术语与第 2 页不一致", severity: "major" },
      { slide: 9, issue: "句尾可以更紧", severity: "nit" },
    ]);
    expect(result.problems).toEqual([
      "slide 1: unresolved review note (blocker) — 编造了 120% 这个数",
      "slide 5: unresolved review note (major) — 术语与第 2 页不一致",
    ]);
    expect(result.warnings).toEqual([
      "slide 9: unresolved review note (nit) — 句尾可以更紧",
    ]);
  });

  test("a round with no notes passes cleanly", () => {
    expect(checkReviewNotes([])).toEqual({ problems: [], warnings: [] });
  });
});
