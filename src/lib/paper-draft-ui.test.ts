import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("paper draft UI", () => {
  it("offers print, PDF, PNG, and a reference view that asks for a screen wake lock", () => {
    const view = read("src/components/paper-draft-view.tsx");
    expect(view).toContain('data-testid="generate-paper-draft"');
    expect(view).toContain("window.print()");
    expect(view).toContain('data-testid="paper-draft-pdf"');
    expect(view).toContain('data-testid="paper-draft-png"');
    expect(view).toContain('wakeLock?.request("screen")');
    expect(view).toContain('data-testid="paper-draft-reference-view"');
    const preview = read("src/components/generate-layout-preview.tsx");
    expect(preview).toContain("PaperDraftView");
    expect(preview).toContain("Save to library");
    const css = read("src/app/globals.css");
    expect(css).toContain(".paper-draft-print-copy");
    expect(css).toContain("body.paper-draft-open");
  });
});
