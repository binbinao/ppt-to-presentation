import { z } from "zod";

const DeckInfo = z.object({
  title: z.string().min(1),
  slideCount: z.number().int().positive(),
  fingerprint: z.string().optional(), // short sha256 of the source pptx (written by parse)
});

export const OutlineSchema = z
  .object({
    deck: DeckInfo,
    slides: z
      .array(
        z.object({
          slide: z.number().int().positive(), // 1-based, aligned with PPT page numbers
          title: z.string(),
          body: z.array(z.string()),
          notes: z.string(),
          image: z.string().min(1), // a slide without a rendered page image breaks render later
        }),
      )
      .min(1),
  })
  .refine((o) => o.deck.slideCount === o.slides.length, {
    message: "deck.slideCount must equal slides.length",
  });

export const ScriptSchema = z
  .object({
    deck: DeckInfo,
    segments: z
      .array(
        z.object({
          slide: z.number().int().positive(),
          narration: z
            .string()
            .min(1)
            .refine((s) => s.trim().length > 0, { message: "narration must not be whitespace-only" }),
          // No durationSec: measured audio length is render-owned and lives in
          // build/plan.json. script.json is a pure LLM artifact again; zod
          // strips a legacy durationSec from older files instead of failing.
        }),
      )
      .min(1),
  })
  .refine((s) => s.deck.slideCount === s.segments.length, {
    message: "deck.slideCount must equal segments.length (copy deck from outline.json verbatim)",
  });

export type Outline = z.infer<typeof OutlineSchema>;
export type Script = z.infer<typeof ScriptSchema>;

// Render plan (build/plan.json): the single render-owned artifact. It is at
// once the TTS cache index (`key` proves an mp3 was synthesized from this
// narration + voice), the frame timeline Remotion renders from, and the
// --props payload — render passes the file itself, so the composition needs
// nothing else. script.json is never written by render.
const PlanSegment = z.object({
  slide: z.number().int().positive(), // 1-based, aligned with PPT page numbers
  key: z.string().min(1), // sha256 of JSON.stringify([voice, narration]) — TTS reuse evidence
  audio: z.string().min(1), // build/-relative mp3 path
  image: z.string().min(1), // build/-relative page image path
  subtitle: z.string(), // caption bar text, derived from narration
  durationSec: z.number().positive(), // ffprobe'd audio length
  frames: z.number().int().positive(), // ceil(durationSec * fps) + pad frames
  startFrame: z.number().int().nonnegative(), // cumulative sum of earlier frames
});

// Segments must be a 1..k prefix in slide order with a contiguous timeline:
// TTS runs serially and rewrites the plan after every segment, so a plan
// interrupted mid-run is a valid prefix (resume reads the keys it has), while
// a gap or duplicate means the plan was hand-edited or corrupted.
export const PlanSchema = z
  .object({
    scriptHash: z.string().min(1), // sha256 of the sorted {slide, narration} pairs
    deckFingerprint: z.string().optional(), // copied from outline.deck.fingerprint
    fps: z.number().int().positive(),
    tailPadSec: z.number().nonnegative(), // silence after each slide's narration
    subtitles: z.boolean(), // caption bar burned in (PPT2VID_SUBTITLES=0 → false)
    slideCount: z.number().int().positive(), // deck.slideCount — a full plan has this many segments
    totalFrames: z.number().int().positive(),
    segments: z.array(PlanSegment).min(1),
  })
  .superRefine((plan, ctx) => {
    let cursor = 0;
    plan.segments.forEach((seg, i) => {
      if (seg.slide !== i + 1) {
        ctx.addIssue({
          code: "custom",
          path: ["segments", i, "slide"],
          message: `slide must be ${i + 1} — plan segments are a gapless 1..k prefix in slide order`,
        });
      }
      if (seg.startFrame !== cursor) {
        ctx.addIssue({
          code: "custom",
          path: ["segments", i, "startFrame"],
          message: `startFrame must be ${cursor} — timeline must be contiguous`,
        });
      }
      cursor += seg.frames;
    });
    if (plan.totalFrames !== cursor) {
      ctx.addIssue({
        code: "custom",
        path: ["totalFrames"],
        message: `totalFrames must equal the sum of segment frames (${cursor})`,
      });
    }
  });

export type Plan = z.infer<typeof PlanSchema>;
export type PlanSegment = z.infer<typeof PlanSegment>;

// Review notes (build/review-notes.json): the agent's self-review findings,
// re-read by the next review run so a finding can't be forgotten between
// rounds. Graded by severity so review can block on blocker/major and only
// warn on nit.
export const ReviewNoteSchema = z.object({
  slide: z.number().int().positive(), // 1-based, aligned with PPT page numbers
  issue: z.string().min(1),
  severity: z.enum(["blocker", "major", "nit"]),
  resolved: z.boolean().optional(),
});

export type ReviewNote = z.infer<typeof ReviewNoteSchema>;

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
}

export function validateOutline(data: unknown): Outline {
  const result = OutlineSchema.safeParse(data);
  if (!result.success) throw new Error(`invalid outline.json — ${formatIssues(result.error)}`);
  return result.data;
}

export function validateScript(data: unknown): Script {
  const result = ScriptSchema.safeParse(data);
  if (!result.success) throw new Error(`invalid script.json — ${formatIssues(result.error)}`);
  return result.data;
}

export function validatePlan(data: unknown): Plan {
  const result = PlanSchema.safeParse(data);
  if (!result.success) throw new Error(`invalid plan.json — ${formatIssues(result.error)}`);
  return result.data;
}
