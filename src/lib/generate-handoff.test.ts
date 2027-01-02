import { describe, expect, it } from "vitest";
import {
  CLIPBOARD_BLOCKED_MESSAGE,
  COPIED_LABEL,
  copyTextDuringTap,
  copyTextForHandoff,
  copyTextSync,
  newTabBlockedMessage,
  pasteInstruction,
} from "./generate-handoff";
import { buildYoutubeHandoffPrompt } from "./generate-prompt";

function fakeDoc(execOk: boolean) {
  const area = {
    value: "",
    style: { position: "", left: "", top: "", width: "", height: "", opacity: "", fontSize: "" },
    setAttribute() {},
    focus() {},
    select() {},
    setSelectionRange() {},
  };
  return {
    area,
    doc: {
      body: {
        appendChild() {},
        removeChild() {},
      },
      createElement: () => area,
      execCommand: (command: string) => command === "copy" && execOk,
    },
  };
}

describe("YouTube prompt contents", () => {
  it("is a full outline prompt, not only the video link", () => {
    const url = "https://www.youtube.com/watch?v=dQw4w9wgGcQ";
    const prompt = buildYoutubeHandoffPrompt({ target: "gemini", youtubeUrl: url, catalogue: [] });
    expect(prompt).toContain(url);
    expect(prompt).toContain("Return only one JSON object");
    expect(prompt).toContain("Use the YouTube video");
    expect(prompt.trim()).not.toBe(url);
    expect(prompt.length).toBeGreaterThan(url.length + 80);
  });
});

describe("copyTextSync", () => {
  it("copies immediately with execCommand", () => {
    const { area, doc } = fakeDoc(true);
    expect(copyTextSync("full prompt text", doc)).toBe(true);
    expect(area.value).toBe("full prompt text");
  });
});

describe("copyTextDuringTap", () => {
  it("starts writeText before waiting, and succeeds when the promise resolves", async () => {
    const calls: string[] = [];
    const { doc } = fakeDoc(false);
    const copied = await copyTextDuringTap(
      "prompt text",
      {
        writeText: async (text) => {
          calls.push(`write:${text}`);
        },
      },
      doc,
    );
    expect(copied).toBe(true);
    expect(calls).toEqual(["write:prompt text"]);
  });

  it("uses the synchronous fallback when writeText rejects", async () => {
    const { area, doc } = fakeDoc(true);
    const copied = await copyTextDuringTap(
      "manual prompt",
      {
        writeText: async () => {
          throw new Error("NotAllowedError");
        },
      },
      doc,
    );
    expect(copied).toBe(true);
    expect(area.value).toBe("manual prompt");
  });

  it("still copies when writeText throws during the tap", async () => {
    const { doc } = fakeDoc(true);
    const copied = await copyTextDuringTap(
      "android prompt",
      {
        writeText: () => {
          throw new Error("clipboard blocked");
        },
      },
      doc,
    );
    expect(copied).toBe(true);
  });

  it("still finishes when writeText never settles, if the tap copy already worked", async () => {
    const { doc } = fakeDoc(true);
    const copied = await copyTextDuringTap(
      "android prompt",
      {
        writeText: () => new Promise(() => undefined),
      },
      doc,
    );
    expect(copied).toBe(true);
  });

  it("does not hang when writeText never settles and the tap copy fails", async () => {
    const { doc } = fakeDoc(false);
    const started = Date.now();
    const copied = await copyTextDuringTap(
      "android prompt",
      {
        writeText: () => new Promise(() => undefined),
      },
      doc,
    );
    expect(copied).toBe(false);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("copies the prompt once when the on-page copy and the clipboard write would both append", async () => {
    let clipboard = "";
    const writes: string[] = [];
    const area = {
      value: "",
      style: { position: "", left: "", top: "", width: "", height: "", opacity: "", fontSize: "" },
      setAttribute() {},
      focus() {},
      select() {},
      setSelectionRange() {},
    };
    const doc = {
      body: {
        appendChild() {},
        removeChild() {},
      },
      createElement: () => area,
      execCommand: (command: string) => {
        if (command !== "copy") return false;
        clipboard += area.value;
        return true;
      },
    };
    const prompt = "YouTube prompt ending. Do not invent an outline.";
    const copied = await copyTextDuringTap(
      prompt,
      {
        writeText: async (text) => {
          writes.push(text);
          clipboard += text;
        },
      },
      doc,
    );
    expect(copied).toBe(true);
    expect(writes).toEqual([]);
    expect(clipboard).toBe(prompt);
    expect(clipboard).not.toBe(prompt + prompt);
  });

  it("returns false when both copy paths fail", async () => {
    const { doc } = fakeDoc(false);
    const copied = await copyTextForHandoff(
      "prompt",
      {
        writeText: async () => {
          throw new Error("blocked");
        },
      },
      doc,
    );
    expect(copied).toBe(false);
    expect(CLIPBOARD_BLOCKED_MESSAGE).toMatch(/copy it yourself/i);
    expect(COPIED_LABEL).toBe("Copied ✓");
    expect(newTabBlockedMessage("Gemini")).toBe("Tap this link to open Gemini.");
    expect(pasteInstruction("Gemini")).toBe("In Gemini, press and hold the message box and tap Paste.");
  });
});
