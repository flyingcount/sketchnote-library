import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("Generate help", () => {
  it("links How Generate works and covers the handoff, Azure, paper, and troubleshooting steps", () => {
    const app = read("src/components/generate-app.tsx");
    expect(app).toContain('href="/generate/help"');
    expect(app).toContain("How Generate works");
    const help = read("src/app/generate/help/page.tsx");
    const readme = read("README.md");
    for (const phrase of [
      "Copy prompt for Gemini",
      "Paste the transcript",
      "Draw on paper",
      "Reference view",
      "Sign in again",
      "Failed to fetch",
      "Show transcript",
    ]) {
      expect(help).toContain(phrase);
      expect(readme).toContain(phrase);
    }
    expect(readme).toContain("14 April 2027");
    expect(readme).toContain("Regenerate Key 1");
    expect(readme).toContain("sketchnote-mini");
    expect(readme).toContain("How Generate works");
  });
});
