// Copies the pdf.js worker and its decoder/font assets into public/pdfjs so the
// worker is served same-origin. The legacy build ships polyfills, so older
// iPad/iPhone Safari versions still work.
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pkgPath = require.resolve("pdfjs-dist/package.json");
const pkgDir = path.dirname(pkgPath);
const version = require(pkgPath).version;
const out = path.join(process.cwd(), "public", "pdfjs");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(pkgDir, "legacy", "build", "pdf.worker.min.mjs"), path.join(out, "pdf.worker.min.mjs"));
for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
  await cp(path.join(pkgDir, dir), path.join(out, dir), { recursive: true });
}
await writeFile(path.join(out, "VERSION"), version + "\n");
console.log(`Copied pdfjs-dist ${version} assets to public/pdfjs`);
