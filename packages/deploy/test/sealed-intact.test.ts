/** The gate verifies that the sealed files and configuration stay intact after the dry run. */
import { execSync } from "node:child_process";
import { describe, expect, onTestFinished, test } from "vitest";
import { main } from "../src/cli.ts";
import { ENV, fakeCloudflare, UPLOADED } from "./fake-cloudflare.ts";
import { fakeIo } from "./gate-io.ts";
import { builtSite, sealedTag } from "./helpers.ts";

/** Runs the gate with a dry run that also runs `script` in the sealed folder. */
async function gate(command: "deploy" | "triggers", script: string) {
  const site = builtSite();
  onTestFinished(site.cleanup);
  const cf = fakeCloudflare({ previous: { bindings: [], tag: await sealedTag(site.root) } });
  const spawn: typeof cf.spawn = (request) => {
    const dir = request.cwd;
    if (request.argv.includes("--dry-run")) execSync(script, { cwd: dir });
    // The gate leaves behind a folder it cannot read.
    onTestFinished(() => void execSync(`chmod -Rf u+rwx '${dir}'; rm -rf '${dir}'`));
    return cf.spawn(request);
  };
  const fake = fakeIo({ env: ENV, spawn, fetch: cf.fetch });
  const code = await main([command, site.root], fake.io);
  return { code, commands: cf.commands, lines: fake.lines };
}

// The site's read allowance is its sealed size, so an unchanged site always fills it; the config is read on its own.
test("the gate goes on when nothing changed and the site fills its whole read allowance", async () => {
  const promoted = ["dry-run", "upload", `promote ${UPLOADED}@100%`];
  expect(await gate("deploy", "mkdir -p .wrangler/tmp")).toMatchObject({ code: 0, commands: promoted });
  expect(await gate("triggers", "mkdir -p .wrangler/tmp")).toMatchObject({
    code: 0,
    commands: ["dry-run", "triggers"],
  });
});

// Scratch files go in the gate's `home-…` folder, so each row makes only the change it names.
describe.each(["deploy", "triggers"] as const)("%s stops with no further Wrangler call when", (command) => {
  test.each([
    [
      "a site file has other bytes of the same size",
      "cd home-*; tr a-y b-z <../site/404.html >t; cp t ../site/404.html",
    ],
    ["a site file is missing", "rm site/404.html"],
    ["a site file was added", "cp site/404.html site/added.html"],
    ["a site file became a link", "mv site/404.html home-*; cd site; ln -s ../home-*/404.html ."],
    ["a site file became a folder", "rm site/404.html; mkdir site/404.html"],
    ["the config changed", "echo >> wrangler.json"],
    ["the config is missing", "rm wrangler.json"],
    ["the config became a link", "mv wrangler.json home-*; ln -s home-*/wrangler.json ."],
    [
      "the config became a folder",
      "mv wrangler.json home-*; mkdir wrangler.json; mv home-*/wrangler.json wrangler.json",
    ],
    ["the sealed folder cannot be read", "chmod 000 site"],
    [".env was added beside the site", "touch .env"],
    ["a folder was added beside the site", "mkdir node_modules"],
    ["a link has a home folder's name", "ln -s site home-abcdef"],
    ["a file was added in .wrangler", "mkdir -p .wrangler/deploy; touch .wrangler/deploy/config.json"],
  ])("%s", async (_name, script) => {
    const { code, commands, lines } = await gate(command, `set -e; ${script}`);
    expect({ code, commands }).toEqual({ code: 1, commands: ["dry-run"] });
    expect(lines).toContain('file-changed: "carry-journal"');
  });
});
