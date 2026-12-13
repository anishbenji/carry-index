import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

export type LaterFile = "index" | "data" | "script";

export interface LargeSite {
  html: string;
  /** Answers the page's requests from the built files, with the build's own headers. */
  serve: (page: Page, options?: { whole?: boolean }) => Promise<Served>;
  remove: () => void;
}

export interface Served {
  /** The files of the later cards and drawings asked for, in order. */
  asked: string[];
  /** Keeps a file back until `release`. */
  hold: (file: LaterFile) => void;
  release: () => void;
  /** What a file answers with from now on; `file` is the file itself. */
  answer: (file: LaterFile, status: number | "file" | "fail") => void;
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/** Builds the site with `count` bags on `/backpacks` (`apps/web/test/large-site/build.ts`) in a folder of its own. */
export function buildLargeSite(count: 21 | 30): LargeSite {
  const dir = mkdtempSync(join(tmpdir(), `cj-large-${count}-`));
  const script = fileURLToPath(new URL("../apps/web/test/large-site/build.ts", import.meta.url));
  const built = spawnSync("bun", [script, String(count), dir], { encoding: "utf8", timeout: 90_000 });
  if (built.status !== 0) throw new Error(`the ${count}-bag site did not build: ${built.stderr}`);
  const client = join(dir, "client");
  // The `/*` block of the build's own `_headers`: its Content Security Policy and Trusted Types rule apply here too.
  const block = /^\/\*\n((?: {2}.*\n)+)/m.exec(readFileSync(join(client, "_headers"), "utf8"))?.[1] ?? "";
  const headers = Object.fromEntries(
    block
      .trim()
      .split("\n")
      .map((line) => {
        const at = line.indexOf(":");
        return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
      }),
  );
  return {
    html: readFileSync(join(client, "backpacks.html"), "utf8"),
    remove: () => rmSync(dir, { recursive: true, force: true }),
    async serve(page, { whole = false } = {}) {
      const held = new Map<LaterFile, Promise<void>>();
      const answers = new Map<LaterFile, number | "file" | "fail">();
      let open: (() => void)[] = [];
      const asked: string[] = [];
      await page.route("**/*", async (route) => {
        const path = decodeURIComponent(new URL(route.request().url()).pathname);
        const kind = /^\/assets\/(?:later-(index|data)|(large-list))-/.exec(path);
        const later = kind && ((kind[1] ?? "script") as LaterFile);
        if (later || path.endsWith(".svg")) asked.push(later ?? path);
        if (later) {
          await held.get(later);
          const answer = answers.get(later) ?? "file";
          if (answer === "fail") return route.abort("connectionfailed");
          if (typeof answer === "number") return route.fulfill({ status: answer, headers, body: "" });
        }
        const file =
          path === "/backpacks"
            ? join(dir, whole ? "whole.html" : "client/backpacks.html")
            : join(client, path.slice(1));
        if (!existsSync(file) || extname(file) === "") return route.fulfill({ status: 404, headers, body: "" });
        return route.fulfill({
          headers: { ...headers, "content-type": TYPES[extname(file)] ?? "application/octet-stream" },
          body: readFileSync(file),
        });
      });
      return {
        asked,
        hold: (file) => {
          held.set(file, new Promise((go) => open.push(go)));
        },
        release: () => {
          held.clear();
          for (const go of open) go();
          open = [];
        },
        answer: (file, status) => {
          answers.set(file, status);
        },
      };
    },
  };
}
