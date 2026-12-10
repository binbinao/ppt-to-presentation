import React from "react";
import { AbsoluteFill, Audio, Composition, Img, Sequence, getInputProps, staticFile } from "remotion";
import { validatePlan, type Plan, type PlanSegment } from "../../schema";
import { audioAssetPath, slideAssetPath } from "../assets";

// One slide: static high-fidelity page image + narration audio + subtitle bar.
// The plan is the composition's only input (--props=build/plan.json) and
// already carries the frame timeline, so nothing here re-derives timing.
const Slide: React.FC<{ segment: PlanSegment; subtitles: boolean }> = ({ segment, subtitles }) => {
  return (
    <AbsoluteFill>
      <Audio src={staticFile(audioAssetPath(segment.audio))} />
      <Img src={staticFile(slideAssetPath(segment.image))} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
      {/* An empty subtitle would still paint an empty bar; skip it. */}
      {subtitles && segment.subtitle ? (
        <div
          style={{
            position: "absolute",
            bottom: 40,
            left: 40,
            right: 40,
            background: "rgba(0,0,0,0.55)",
            color: "white",
            padding: "12px 20px",
            borderRadius: 8,
            fontSize: 26,
          }}
        >
          {segment.subtitle}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// Whole deck in ONE composition: every page is a <Sequence> placed at its
// startFrame, audio and picture encoded in the same pass. This is what makes
// cross-page transitions possible at all — per-segment renders joined by
// ffmpeg concat are separate mp4s with no overlapping frames.
export const DeckComposition: React.FC<{ plan: Plan }> = ({ plan }) => {
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {plan.segments.map((segment) => (
        <Sequence
          key={segment.slide}
          name={`slide-${segment.slide}`}
          from={segment.startFrame}
          durationInFrames={segment.frames}
        >
          <Slide segment={segment} subtitles={plan.subtitles} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

// The plan IS the input props: `--props=build/plan.json` makes the file's
// whole JSON object the input props (Remotion only treats the value as JSON
// text when it doesn't name an existing file). defaultProps carries the same
// plan under a `plan` key, which input props never define, so nothing is
// clobbered by the merge. validatePlan re-checks the timeline invariants
// inside the bundle: a hand-edited plan fails here rather than rendering a
// silently wrong video.
export const RemotionRoot: React.FC = () => {
  const input = getInputProps<Record<string, unknown>>();
  if (typeof input !== "object" || input === null || Object.keys(input).length === 0) {
    throw new Error("render: missing input props — pass --props=build/plan.json to remotion render");
  }
  const plan = validatePlan(input);

  return (
    <Composition
      id="deck"
      component={DeckComposition}
      defaultProps={{ plan }}
      durationInFrames={plan.totalFrames}
      fps={plan.fps}
      width={1920}
      height={1080}
    />
  );
};
