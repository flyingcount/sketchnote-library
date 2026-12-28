import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored pdf.js worker and decoder assets copied by scripts/copy-pdfjs-assets.mjs.
    "public/pdfjs/**",
    // Vendored tesseract.js OCR worker and WASM core copied by scripts/copy-ocr-assets.mjs.
    "public/ocr/**",
  ]),
]);

export default eslintConfig;
