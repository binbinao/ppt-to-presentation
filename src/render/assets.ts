// Path mapping between build/ (what the plan records) and public/ (what
// Remotion serves via staticFile). Pure, so both the render CLI and the
// compositions share one definition and tests can cover it without React.

// staticFile path for a plan-relative asset: "build/audio/segment-1.mp3" →
// "audio/segment-1.mp3".
export const slideAssetPath = (imageRel: string): string => imageRel.replace(/^build\//, "");
export const audioAssetPath = (audioRel: string): string => audioRel.replace(/^build\//, "");

// Destination under public/ for a plan-relative asset.
export const publicAssetPath = (rel: string): string => `public/${rel.replace(/^build\//, "")}`;
