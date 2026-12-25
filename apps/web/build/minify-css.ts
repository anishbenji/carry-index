import { createRequire } from "node:module";

// `vite.config.ts` resolves the same minifier: Vite's own, which Bun's isolated dependency layout hides from this package.
const vite = createRequire(import.meta.url).resolve("vite");
const { transform } = createRequire(vite)("lightningcss");

/**
 * A stylesheet minified for a page. Vite minifies only the sheets it is given as inputs, so one the build reads from disk
 * would reach readers as it is written.
 */
export const minifyCss = (filename: string, code: Uint8Array): string =>
  transform({ filename, code, minify: true }).code.toString();
