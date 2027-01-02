import { describe, expect, it } from "vitest";
import { canonicalYouTubeUrl, parseYouTubeVideoId } from "./generate-youtube";

describe("parseYouTubeVideoId", () => {
  it("reads watch, share, shorts, and embed links", () => {
    expect(parseYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9wgGcQ")).toBe("dQw4w9wgGcQ");
    expect(parseYouTubeVideoId("https://youtu.be/dQw4w9wgGcQ")).toBe("dQw4w9wgGcQ");
    expect(parseYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9wgGcQ")).toBe("dQw4w9wgGcQ");
    expect(parseYouTubeVideoId("https://www.youtube.com/embed/dQw4w9wgGcQ")).toBe("dQw4w9wgGcQ");
    expect(parseYouTubeVideoId("dQw4w9wgGcQ")).toBe("dQw4w9wgGcQ");
  });

  it("rejects unrelated addresses", () => {
    expect(parseYouTubeVideoId("https://example.com/watch?v=dQw4w9wgGcQ")).toBeNull();
    expect(parseYouTubeVideoId("not a link")).toBeNull();
    expect(parseYouTubeVideoId("")).toBeNull();
  });

  it("builds a canonical watch URL", () => {
    expect(canonicalYouTubeUrl("dQw4w9wgGcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9wgGcQ");
  });
});
