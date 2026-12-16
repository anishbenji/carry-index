// @vitest-environment node
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { CARDS_IN_HTML } from "../build/later-cards.ts";

const repo = resolve(import.meta.dirname, "../../..");

// The size CLI locates the site relative to its own source. Give it the real budgets and a private dist.
function checkSize(root: string) {
  cpSync(join(repo, "package.json"), join(root, "package.json"));
  cpSync(join(repo, "packages/checks/src"), join(root, "packages/checks/src"), { recursive: true });
  for (const path of ["node_modules", "packages/deploy"]) symlinkSync(join(repo, path), join(root, path), "dir");
  execFileSync("bun", ["run", "size"], { cwd: root, stdio: "pipe" });
}

it.each([19, 21, 30, "sling"] as const)(
  "builds the backpack lists with %s",
  (count) => {
    const root = mkdtempSync(join(tmpdir(), "cj-listing-"));
    try {
      const dist = join(root, "apps/web/dist");
      mkdirSync(dist, { recursive: true });
      const sling = count === "sling";
      execFileSync("bun", [join(import.meta.dirname, "large-site/build.ts"), sling ? "19" : String(count), root], {
        env: { ...process.env, LARGE_LIST_VARIANT: sling ? "sling" : "x-pac" },
      });
      for (const name of ["client", "client.sheets"]) renameSync(join(root, name), join(dist, name));
      const read = (path: string) => readFileSync(join(dist, path), "utf8");
      const first = read("client/backpacks.html");
      const shared = read("client.sheets/listing.css");
      expect(shared).not.toContain("synthetic-pack-");
      expect(shared).not.toContain('data-scale="sling:');
      expect(read("client/backpacks/uhmwpe.html")).toContain(shared);
      const own = "client.sheets/large-list.css";
      checkSize(root);
      if (sling) {
        expect(existsSync(join(dist, own))).toBe(false);
        expect(first).toContain(shared);
        return;
      }
      expect(read(own)).toContain(`[data-model="synthetic-pack-${count}"]`);
      expect(first).toContain(read(own));
      const fragments = (html: string) =>
        [...html.matchAll(/id="(bag-[^"]+)"/g)].map((match) => match[0]).sort((a, b) => a.localeCompare(b));
      expect(fragments(first)).toHaveLength(count);
      if (count > CARDS_IN_HTML) {
        const links = /<noscript><nav[^>]*>(.*?)<\/nav><\/noscript>/s.exec(first)?.[1];
        expect(links).toContain('href="/backpacks/page/2"');
        expect(links).toContain('href="/backpacks/compare"');
        expect(fragments(read("client/backpacks/page/2.html"))).toEqual(fragments(first));
        expect(read("client/backpacks/compare.html")).toContain("<table");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  180_000,
);
