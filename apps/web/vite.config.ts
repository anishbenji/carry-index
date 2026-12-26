import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";
import { moduleGraph } from "../../packages/deploy/src/graph-plugin.ts";
import { siteInputs } from "./build/load-site.ts";
import { staticSite } from "./build/static-site.ts";

const app = fileURLToPath(new URL(".", import.meta.url).href);
const repo = fileURLToPath(new URL("../../", import.meta.url).href);

const viewerPath = `${app}src/viewer.css`;
// Resolve the same minifier Vite uses in Bun's isolated dependency layout.
const { transform } = createRequire(import.meta.resolve("vite"))("lightningcss");
const minify = (filename: string) =>
  transform({ filename, code: readFileSync(filename), minify: true }).code.toString();
const viewerCss = minify(viewerPath);
/** What the site is built from, for a browser-test build that changes the catalogue alone (`e2e/one-page-site.ts`). */
export const siteOptions = {
  root: app,
  fitCss: { summary: minify(`${app}src/fit.css`), rules: minify(`${app}src/airlines.css`) },
  ...siteInputs(repo),
  sharing: `${app}build/sharing`,
  headers: `${app}public/_headers`,
  allowedScripts: ["controls", "listing", "bags"],
};
const digest = createHash("sha256").update(viewerCss).digest();
const viewerFile = `assets/viewer-${digest.toString("base64url").slice(0, 8)}.css`;

/**
 * The static-first public site (ADR-0015). `vite build` builds the site stylesheet; `staticSite` runs the pipeline's
 * catalogue export (`packages/pipeline/src/cli/export.ts`, into `dist/client.catalogue.json`, removed once read) and renders every page with
 * its stylesheet inlined into `dist/client`, the folder the deploy gate checks and seals. The only scripts are the
 * inline boot snippet, the hashed controls module (with the listing island it imports) and the directory's island, built from `src/scripts`.
 */
export default defineConfig({
  define: {
    __VIEWER_ASSET__: JSON.stringify({ url: `/${viewerFile}`, integrity: `sha256-${digest.toString("base64")}` }),
  },
  css: {
    lightningcss: {
      // Lightning CSS's light-dark() fallback (Features.LightDark, 1 << 20 in lightningcss 1.33): with it on, every
      // `color-scheme` declaration also writes two --lightningcss-light/-dark variables, and the sheet gains one more
      // media rule, about 300 bytes on every page, for a function no stylesheet here uses. Minification only; the
      // rules and their order are unchanged.
      exclude: 1 << 20,
    },
  },
  // moduleGraph: the build fails on any private module it resolved, and writes the report the deploy gate requires
  // beside the output folder (packages/deploy, security-sol r2 S2-4).
  plugins: [
    solid(),
    moduleGraph({ repoRoot: repo }),
    staticSite(siteOptions),
    {
      name: "cj-viewer-style",
      enforce: "post",
      buildStart() {
        this.addWatchFile(viewerPath);
      },
      generateBundle() {
        this.emitFile({ type: "asset", fileName: viewerFile, source: viewerCss });
      },
    },
  ],
  // packages/deploy (privacy-wall design v2) copies only allow-listed files from the build into the sealed artifact.
  // Loopback only: Vite 8.3.8 bundles a ws release open to a reply-flood DoS, and no fixed Vite 8 exists yet.
  server: {
    host: "localhost",
    // No cross-origin reads: a page on another local port must not fetch from the dev server.
    cors: false,
    fs: {
      // Only this app, the workspace packages it imports and installed packages; not the rest of the checkout.
      allow: [app, `${repo}packages/schema`, `${repo}node_modules`],
      // A configured list replaces Vite's, so Vite 8.3.8's defaults come first; then Wrangler's local secrets.
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        ".dev.vars",
        ".dev.vars.*",
      ],
    },
  },
  build: {
    // Nothing inlined as a data URL: every asset is emitted, so the module-graph check sees its original file (S3-1).
    assetsInlineLimit: 0,
    modulePreload: false,
    outDir: "dist/client",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        styles: "src/styles.css",
        "styles-home": "src/landing.css",
        // The bag pages' sheet (the shared one plus their rules) and the listing's (the bag sheet plus its own rules);
        // build/site.ts picks per page.
        "styles-bag": "src/bag.css",
        "styles-listing": "src/listing.css",
        controls: "src/scripts/controls.ts",
        bags: "src/scripts/bags.ts",
      },
      output: {
        entryFileNames: "assets/[name]-[hash:8].js",
        chunkFileNames: "assets/[name]-[hash:8].js",
      },
    },
  },
});
