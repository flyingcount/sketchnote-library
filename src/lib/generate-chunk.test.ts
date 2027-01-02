import { describe, expect, it } from "vitest";
import {
  azureJobTooLarge,
  chunkProgressLabel,
  MAX_AZURE_CHUNKS,
  splitAzureChunks,
} from "./generate-chunk";

describe("Azure chunking", () => {
  it("keeps a short source as one part", () => {
    expect(splitAzureChunks("Short notes about paper.")).toEqual(["Short notes about paper."]);
  });

  it("splits long text on paragraph boundaries", () => {
    const paragraph = "Word ".repeat(2_000).trim();
    const text = `${paragraph}\n\n${paragraph}\n\n${paragraph}`;
    const chunks = splitAzureChunks(text, 12_000);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join("\n\n").replace(/\s+/g, " ")).toContain("Word");
    expect(chunks.every((chunk) => chunk.length <= 12_000)).toBe(true);
  });

  it("labels progress as Asking Azure chunk N of M", () => {
    expect(chunkProgressLabel(2, 5)).toBe("Asking Azure... chunk 2 of 5");
  });

  it("rejects a source that needs more than the chunk cap", () => {
    const text = "Paragraph about sketchnotes.\n\n".repeat(4_000);
    expect(splitAzureChunks(text).length).toBeGreaterThan(MAX_AZURE_CHUNKS);
    expect(azureJobTooLarge(text)).toBe(true);
  });
});
