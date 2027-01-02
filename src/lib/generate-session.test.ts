import { describe, expect, it } from "vitest";
import { coerceGenerateSession, emptyGenerateSession, sessionHasContent, stampSession } from "./generate-session";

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

  it("stamps the current session id", () => {
    const stamped = stampSession(emptyGenerateSession(), "2027-01-02T02:00:00.000Z");
    expect(stamped.id).toBe("current");
    expect(stamped.updatedAt).toBe("2027-01-02T02:00:00.000Z");
  });
});
