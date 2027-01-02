import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AboutButton, AboutDetails } from "../components/about-dialog";

const root = path.resolve(import.meta.dirname, "../..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("About button and dialog", () => {
  it("renders a nav-style About button and the version details with Check for updates", () => {
    const button = renderToStaticMarkup(
      createElement(AboutButton, {
        className: "tap flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-sm font-medium whitespace-nowrap",
      }),
    );
    expect(button).toContain('data-testid="about-button"');
    expect(button).toContain(">About<");
    expect(button).toContain("rounded-xl");
    expect(button).not.toContain('data-testid="about-card"');
    expect(button).not.toContain('data-testid="about-dialog"');

    const details = renderToStaticMarkup(createElement(AboutDetails));
    expect(details).toContain('data-testid="about-details"');
    expect(details).toContain("Sketchnote Library");
    expect(details).toContain("Check for updates");
    expect(details).toContain('data-testid="about-version"');
    expect(details).toContain('data-testid="about-commit"');
    expect(details).toContain('data-testid="about-built"');
  });

  it("places About immediately to the right of Generate and removes the old cards", () => {
    const nav = read("src/components/section-nav.tsx");
    const practiceIndex = nav.indexOf('data-testid="nav-practice"');
    const generateIndex = nav.indexOf('data-testid="nav-generate"');
    const aboutIndex = nav.indexOf("<AboutButton");
    expect(practiceIndex).toBeGreaterThan(-1);
    expect(generateIndex).toBeGreaterThan(practiceIndex);
    expect(aboutIndex).toBeGreaterThan(generateIndex);

    for (const file of [
      "src/components/library-app.tsx",
      "src/components/palette-app.tsx",
      "src/components/cheatsheet-app.tsx",
      "src/components/practice-app.tsx",
      "src/components/generate-app.tsx",
    ]) {
      const source = read(file);
      expect(source).not.toContain("AboutCard");
      expect(source).not.toContain("about-card");
    }

    expect(existsSync(path.join(root, "src/components/about-card.tsx"))).toBe(false);

    const dialog = read("src/components/about-dialog.tsx");
    expect(dialog).toContain('data-testid="about-dialog"');
    expect(dialog).toContain("Check for updates");
    expect(dialog).toContain("Close");
    expect(dialog).toContain('event.key === "Escape"');
    expect(dialog).toContain("items-end");
    expect(dialog).toContain("sm:items-center");
    expect(dialog).toContain("event.target === event.currentTarget");
  });

  it("keeps the update banner and stamps version 1.1.13", () => {
    const banner = read("src/components/update-banner.tsx");
    expect(banner).toContain("A newer version is available — Reload");
    const pkg = JSON.parse(read("package.json")) as { version: string };
    expect(pkg.version).toBe("1.1.13");
  });

  it("asks for OneDrive sign-in again without requiring Disconnect first", () => {
    const dialog = read("src/components/onedrive-dialog.tsx");
    expect(dialog).toContain("Sign in again");
    expect(dialog).toContain('data-testid="onedrive-signin-again-button"');
    expect(dialog).toContain("You do not need to disconnect first");
    const header = read("src/components/onedrive-header-controls.tsx");
    expect(header).toContain('sync.status === "needs-sign-in" ? "Sign in again"');
  });
});
