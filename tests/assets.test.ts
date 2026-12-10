import { describe, test, expect } from "bun:test";
import { audioAssetPath, publicAssetPath, slideAssetPath } from "../src/render/assets";

// The plan records assets relative to build/; Remotion serves them from
// public/ via staticFile. A wrong mapping renders a black page or silence
// instead of failing, so the mapping is pinned here.
describe("asset path mapping", () => {
  test("strips the build/ prefix for staticFile", () => {
    expect(slideAssetPath("build/slides/slide-1.png")).toBe("slides/slide-1.png");
    expect(audioAssetPath("build/audio/segment-1.mp3")).toBe("audio/segment-1.mp3");
  });

  test("maps a plan-relative asset to its destination under public/", () => {
    expect(publicAssetPath("build/slides/slide-12.png")).toBe("public/slides/slide-12.png");
    expect(publicAssetPath("build/audio/segment-12.mp3")).toBe("public/audio/segment-12.mp3");
  });

  test("only strips a leading build/, not one in the middle", () => {
    expect(slideAssetPath("build/slides/build-1.png")).toBe("slides/build-1.png");
    expect(publicAssetPath("build/slides/build-1.png")).toBe("public/slides/build-1.png");
  });

  test("leaves a path that has no build/ prefix alone", () => {
    expect(slideAssetPath("slides/slide-1.png")).toBe("slides/slide-1.png");
    expect(publicAssetPath("slides/slide-1.png")).toBe("public/slides/slide-1.png");
  });
});
