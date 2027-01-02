import { describe, expect, it } from "vitest";
import {
  clearAnswerAndOutline,
  coerceGenerateSession,
  emptyGenerateSession,
  sessionHasContent,
  stampSession,
} from "./generate-session";

describe("generate session helpers", () => {
  it("starts empty and reports when a draft has content", () => {
    const empty = emptyGenerateSession("2027-01-02T00:00:00.000Z");
    expect(sessionHasContent(empty)).toBe(false);
    expect(sessionHasContent({ ...empty, sourceText: "Hello" })).toBe(true);
  });

  it("restores a saved draft and drops a broken outline", () => {
    const restored = coerceGenerateSession({
      sourceText: "Keep this paste",
      prompt: "Prompt text",
      pastedAnswer: "Answer text",
      lastHandoff: "copilot",
      outline: { title: "Nope" },
      updatedAt: "2027-01-02T01:00:00.000Z",
    });
    expect(restored?.sourceText).toBe("Keep this paste");
    expect(restored?.prompt).toBe("Prompt text");
    expect(restored?.pastedAnswer).toBe("Answer text");
    expect(restored?.lastHandoff).toBe("copilot");
    expect(restored?.outline).toBeNull();
  });

  it("clears the answer and outline but keeps the source and prompt", () => {
    const cleared = clearAnswerAndOutline({
      ...emptyGenerateSession("2027-01-02T00:00:00.000Z"),
      sourceText: "Keep this paste",
      extractedText: "Keep this PDF text",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
      prompt: "Keep this prompt",
      pastedAnswer: "Old answer",
      outline: {
        title: "Old outline",
        sourceLabel: "",
        ideas: [],
        links: [],
        flow: "linear",
      },
      parseNotice: "Outline ready.",
      parseError: "Old error",
      tryAgainPrompt: "Try again",
      usedBulletFallback: true,
      lastHandoff: "gemini",
      layoutDraft: null,
    });
    expect(cleared.sourceText).toBe("Keep this paste");
    expect(cleared.extractedText).toBe("Keep this PDF text");
    expect(cleared.youtubeUrl).toBe("https://www.youtube.com/watch?v=dQw4w9wgGcQ");
    expect(cleared.prompt).toBe("Keep this prompt");
    expect(cleared.lastHandoff).toBe("gemini");
    expect(cleared.pastedAnswer).toBe("");
    expect(cleared.outline).toBeNull();
    expect(cleared.parseNotice).toBeNull();
    expect(cleared.parseError).toBeNull();
    expect(cleared.tryAgainPrompt).toBeNull();
    expect(cleared.usedBulletFallback).toBe(false);
  });

  it("stamps the current session id", () => {
    const stamped = stampSession(emptyGenerateSession(), "2027-01-02T02:00:00.000Z");
    expect(stamped.id).toBe("current");
    expect(stamped.updatedAt).toBe("2027-01-02T02:00:00.000Z");
  });
});
