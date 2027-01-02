import { describe, expect, it } from "vitest";
import { CLIPBOARD_BLOCKED_MESSAGE, copyTextForHandoff, newTabBlockedMessage } from "./generate-handoff";

describe("copyTextForHandoff", () => {
  it("uses the Clipboard API when it works", async () => {
    const written: string[] = [];
    const ok = await copyTextForHandoff("prompt text", {
      writeText: async (text) => {
        written.push(text);
      },
    });
    expect(ok).toBe(true);
    expect(written).toEqual(["prompt text"]);
  });

  it("falls back to a selected textarea when Safari refuses the Clipboard API", async () => {
    let copied = "";
    const area = {
      value: "",
      style: { position: "", left: "", top: "", opacity: "" },
      setAttribute() {},
      select() {},
      setSelectionRange() {},
    };
    const ok = await copyTextForHandoff(
      "manual prompt",
      {
        writeText: async () => {
          throw new Error("NotAllowedError");
        },
      },
      {
        body: {
          appendChild() {},
          removeChild() {},
        },
        createElement: () => area,
        execCommand: (command) => {
          if (command === "copy") {
            copied = area.value;
            return true;
          }
          return false;
        },
      },
    );
    expect(ok).toBe(true);
    expect(copied).toBe("manual prompt");
  });

  it("returns false when both copy paths fail", async () => {
    const ok = await copyTextForHandoff(
      "prompt",
      {
        writeText: async () => {
          throw new Error("blocked");
        },
      },
      undefined,
    );
    expect(ok).toBe(false);
    expect(CLIPBOARD_BLOCKED_MESSAGE).toMatch(/copy it yourself/i);
    expect(newTabBlockedMessage("Gemini")).toBe("Tap this link to open Gemini.");
  });
});
