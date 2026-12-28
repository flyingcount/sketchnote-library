// Copies the tesseract.js worker, LSTM WASM core, and English language data into
// public/ocr so handwriting OCR runs 100% locally and same-origin (no external CDN,
// works offline once cached).
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const tesseractPkgPath = require.resolve("tesseract.js/package.json");
const tesseractDir = path.dirname(tesseractPkgPath);
const tesseractVersion = require(tesseractPkgPath).version;

const coreDir = path.dirname(require.resolve("tesseract.js-core/package.json"));
const engDir = path.dirname(require.resolve("@tesseract.js-data/eng/package.json"));

const out = path.join(process.cwd(), "public", "ocr");
await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, "core"), { recursive: true });
await mkdir(path.join(out, "lang"), { recursive: true });

await cp(path.join(tesseractDir, "dist", "worker.min.js"), path.join(out, "worker.min.js"));

const lstmCoreFiles = [
  "tesseract-core-lstm.wasm",
  "tesseract-core-lstm.wasm.js",
  "tesseract-core-simd-lstm.wasm",
  "tesseract-core-simd-lstm.wasm.js",
  "tesseract-core-relaxedsimd-lstm.wasm",
  "tesseract-core-relaxedsimd-lstm.wasm.js",
];
for (const file of lstmCoreFiles) {
  await cp(path.join(coreDir, file), path.join(out, "core", file));
}

await cp(
  path.join(engDir, "4.0.0_best_int", "eng.traineddata.gz"),
  path.join(out, "lang", "eng.traineddata.gz"),
);
await writeFile(path.join(out, "VERSION"), tesseractVersion + "\n");
console.log(`Copied tesseract.js ${tesseractVersion} OCR assets to public/ocr`);
