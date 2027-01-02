// Copies the pdf.js worker and its decoder/font assets into public/pdfjs so the
// worker is served same-origin. The worker entry loads Safari 16 polyfills first,
// because the worker has its own global scope and pdf.js 6 calls
// Promise.withResolvers even in the legacy build.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pkgPath = require.resolve("pdfjs-dist/package.json");
const pkgDir = path.dirname(pkgPath);
const version = require(pkgPath).version;
const out = path.join(process.cwd(), "public", "pdfjs");
const polyfillSrc = path.join(process.cwd(), "src", "lib", "pdf-polyfills.mjs");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(pkgDir, "legacy", "build", "pdf.worker.min.mjs"), path.join(out, "pdf.worker.impl.min.mjs"));
await cp(polyfillSrc, path.join(out, "pdf-polyfills.mjs"));
await writeFile(
  path.join(out, "pdf.worker.min.mjs"),
  [
    "/* Sketchnote Library pdf.js worker entry: Safari 16 polyfills, then the legacy worker. */",
    'import "./pdf-polyfills.mjs";',
    'import "./pdf.worker.impl.min.mjs";',
    "",
  ].join("\n"),
);
for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
  await cp(path.join(pkgDir, dir), path.join(out, dir), { recursive: true });
}
await writeFile(path.join(out, "VERSION"), version + "\n");

const polyfill = await readFile(path.join(out, "pdf-polyfills.mjs"), "utf8");
if (
  !polyfill.includes("PromiseCtor.withResolvers") ||
  !polyfill.includes("Symbol.asyncIterator") ||
  !polyfill.includes("transferToFixedLength")
) {
  throw new Error("pdf.js Safari 16 polyfills are missing from src/lib/pdf-polyfills.mjs");
}
const workerEntry = await readFile(path.join(out, "pdf.worker.min.mjs"), "utf8");
if (!workerEntry.includes('import "./pdf-polyfills.mjs"')) {
  throw new Error("pdf.js worker entry must load Safari 16 polyfills first");
}

console.log(`Copied pdfjs-dist ${version} assets to public/pdfjs`);
