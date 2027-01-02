import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");

function walk(dir: string, files: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === ".git") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

describe("Generate secrets stay out of the repo and the client", () => {
  it("lists env names only in .env.example", () => {
    const example = readFileSync(path.join(root, ".env.example"), "utf8");
    expect(example).toContain("SKETCHNOTE_AZURE_OPENAI_ENDPOINT=");
    expect(example).toContain("SKETCHNOTE_AZURE_OPENAI_API_KEY=");
    expect(example).toContain("SKETCHNOTE_AZURE_OPENAI_DEPLOYMENT=");
    expect(example).toContain("SKETCHNOTE_GENERATOR_PASSPHRASE=");
    expect(example).toContain("SKETCHNOTE_GENERATOR_COOKIE_SECRET=");
    expect(example).not.toMatch(/NEXT_PUBLIC_SKETCHNOTE/);
    for (const line of example.split("\n")) {
      if (!line.startsWith("SKETCHNOTE_")) continue;
      expect(line).toMatch(/^SKETCHNOTE_[A-Z0-9_]+=$/);
    }
  });

  it("does not put Azure env reads or openai.azure.com in client components", () => {
    const clientFiles = [
      "src/components/generate-app.tsx",
      "src/lib/generate-azure-client.ts",
      "src/lib/generate-azure-limits.ts",
      "src/lib/generate-messages.ts",
    ];
    for (const file of clientFiles) {
      const text = readFileSync(path.join(root, file), "utf8");
      expect(text).not.toContain("process.env");
      expect(text).not.toContain("openai.azure.com");
      expect(text).not.toContain("SKETCHNOTE_AZURE_OPENAI_API_KEY");
    }
  });

  it("does not commit a real-looking Azure key", () => {
    const files = walk(root).filter((file) => /\.(ts|tsx|js|mjs|json|md|example)$/.test(file));
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/SKETCHNOTE_AZURE_OPENAI_API_KEY\s*[:=]\s*['\"][A-Za-z0-9]{20,}/);
    }
  });
});
