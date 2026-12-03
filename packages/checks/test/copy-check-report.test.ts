import { mkdirSync, readdirSync, readFileSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MAX_FINDING_CHARS, MAX_REPORTED_FINDINGS } from "../../deploy/src/copy-voice.ts";
import { inCi } from "../src/ci-log.ts";
import { COPY_CHECK_SCAN_FAILED, copyCheckReport, runCopyCheck } from "../src/copy-check-report.ts";
import { makeTree } from "./helpers.ts";

const page = (body: string): string =>
  `<!doctype html><html lang="en"><title>Example</title><body>${body}</body></html>`;

/** A built site with a clean page, a page whose sentence carries a synthetic address, and one that cannot be read. */
const failingSite = () =>
  makeTree({
    "index.html": page("<p>Clean.</p>"),
    "fabrics/private-name.html": page("<p>I found no reply from person@example.com about it.</p>"),
    "broken.html": page("<p>ok</p><!-- never closed"),
  });

describe("copyCheckReport in CI: counts only, as the log is public (security review P1)", () => {
  it("fails without printing any page's name or text", () => {
    const tree = failingSite();
    try {
      const report = copyCheckReport(tree.root, { ci: true });
      expect(report.exitCode).toBe(1);
      expect(report.lines).toEqual([
        "copy-check: 3 built page(s) read, 1 with a finding, 1 unread",
        "FAIL copy-check: page names and text are not printed in CI; run `bun run copy-check` locally",
      ]);
      const printed = report.lines.join("\n");
      for (const secret of ["person@example.com", "I found no", "private-name", "broken", tree.root]) {
        expect(printed.includes(secret), "a page's name or text reached the CI log").toBe(false);
      }
    } finally {
      tree.cleanup();
    }
  });

  it("passes a clean site and fails an empty one", () => {
    const clean = makeTree({ "index.html": page("<p>Clean.</p>") });
    const empty = makeTree({ "a.txt": "x" });
    try {
      expect(copyCheckReport(clean.root, { ci: true })).toEqual({
        lines: ["copy-check: 1 built page(s) read, 0 with a finding, 0 unread"],
        exitCode: 0,
      });
      expect(copyCheckReport(empty.root, { ci: true }).exitCode).toBe(1);
    } finally {
      clean.cleanup();
      empty.cleanup();
    }
  });
});

describe("copyCheckReport on a local run: opaque references on the terminal, detail in a private file (security review r5)", () => {
  /** A fresh folder for the diagnostics file, apart from the site. */
  const scratch = () => makeTree({});

  it("prints each failing page by an opaque reference and a fixed rule id, never its name, phrase or sentence", () => {
    const tree = failingSite();
    const temp = scratch();
    try {
      const report = copyCheckReport(tree.root, { ci: false, tempDir: temp.root });
      expect(report.exitCode).toBe(1);
      const printed = report.lines.join("\n");
      for (const secret of ["person@example.com", "I found no", "reply from", "private-name", "broken", tree.root]) {
        expect(printed.includes(secret), "a page's name or text reached the terminal").toBe(false);
      }
      expect(report.lines.slice(0, 3)).toEqual([
        expect.stringMatching(/^FAIL #1 [0-9a-f]{8}: copy-check\/unread$/),
        expect.stringMatching(/^FAIL #2 [0-9a-f]{8}: copy-check\/found-none$/),
        "copy-check: 3 built page(s) read, 1 finding(s), 1 unread",
      ]);
      expect(report.lines[3]).toMatch(
        /^copy-check: file names, phrases and sentences for the #references above are in .+ \(private: never paste or upload it\)$/,
      );
      expect(report.lines).toHaveLength(4);
    } finally {
      tree.cleanup();
      temp.cleanup();
    }
  });

  it("writes each finding's file, phrase and sentence to an owner-only file outside the site", () => {
    const tree = failingSite();
    const temp = scratch();
    try {
      copyCheckReport(tree.root, { ci: false, tempDir: temp.root });
      const [folder] = readdirSync(temp.root);
      const file = join(temp.root, folder ?? "", "diagnostics.txt");
      expect(statSync(file).mode & 0o777).toBe(0o600);
      const lines = readFileSync(file, "utf8").trimEnd().split("\n");
      expect(lines[0]).toMatch(/^key [0-9a-f]{64}$/);
      expect(lines.slice(1)).toEqual([
        expect.stringMatching(/^#1 [0-9a-f]{8} copy-check\/unread file="broken.html"$/),
        expect.stringMatching(
          /^#2 [0-9a-f]{8} copy-check\/found-none file="fabrics\/private-name.html" phrase="I found no" sentence="I found no reply from person@example.com about it."$/,
        ),
      ]);
    } finally {
      tree.cleanup();
      temp.cleanup();
    }
  });

  it("escapes control and format characters in the diagnostics file", () => {
    const tree = makeTree({ "index.html": page("<p>I found no \u001b[31mred\u009b text\u202e here.</p>") });
    const temp = scratch();
    try {
      copyCheckReport(tree.root, { ci: false, tempDir: temp.root });
      const [folder] = readdirSync(temp.root);
      const text = readFileSync(join(temp.root, folder ?? "", "diagnostics.txt"), "utf8");
      const raw = [...text].filter((c) => {
        const code = c.codePointAt(0) ?? 0;
        return (code < 0x20 && code !== 0x0a) || (code >= 0x7f && code <= 0x9f) || code === 0x202e;
      });
      expect(raw.length, "a raw control character was written").toBe(0);
      expect(text).toContain('sentence="I found no \\u001b[31mred\\u009b text\\u202e here."');
    } finally {
      tree.cleanup();
      temp.cleanup();
    }
  });

  it("keeps only the capped findings, reports how many it left out, and still fails (73@security-sol r1 P2)", () => {
    const sentences = Array.from({ length: 5 }, (_, i) => `<p>I found no reply ${i}.</p>`).join("");
    const tree = makeTree({ "a.html": sentences, "b.html": "<p>I found no answer.</p>" });
    const temp = scratch();
    try {
      const report = copyCheckReport(tree.root, { ci: false, tempDir: temp.root, limits: { maxFindings: 3 } });
      expect(report.exitCode).toBe(1);
      expect(report.lines.filter((line) => line.startsWith("FAIL #")).length).toBe(3);
      expect(report.lines).toContain("copy-check: 2 built page(s) read, 6 finding(s), 0 unread");
      expect(report.lines).toContain(
        "FAIL copy-check: 3 more finding(s) omitted after the first 3; fix those and run again",
      );
      const [folder] = readdirSync(temp.root);
      const kept = readFileSync(join(temp.root, folder ?? "", "diagnostics.txt"), "utf8")
        .trimEnd()
        .split("\n");
      expect(kept.length, "the key line and the three kept findings").toBe(4);
    } finally {
      tree.cleanup();
      temp.cleanup();
    }
  });

  it("caps a build of many short failing sentences at MAX_REPORTED_FINDINGS by default", () => {
    const over = MAX_REPORTED_FINDINGS + 40;
    const tree = makeTree({
      "many.html": page(Array.from({ length: over }, (_, i) => `<p>I found no reply ${i}.</p>`).join("")),
    });
    const temp = scratch();
    try {
      const report = copyCheckReport(tree.root, { ci: false, tempDir: temp.root });
      expect(report.exitCode).toBe(1);
      expect(report.lines.filter((line) => line.startsWith("FAIL #")).length).toBe(MAX_REPORTED_FINDINGS);
      expect(report.lines).toContain(
        `FAIL copy-check: 40 more finding(s) omitted after the first ${MAX_REPORTED_FINDINGS}; fix those and run again`,
      );
      // A lowered cap can never raise the built-in one.
      const raised = copyCheckReport(tree.root, { ci: false, tempDir: temp.root, limits: { maxFindings: over * 2 } });
      expect(raised.lines.filter((line) => line.startsWith("FAIL #")).length).toBe(MAX_REPORTED_FINDINGS);
    } finally {
      tree.cleanup();
      temp.cleanup();
    }
  });

  it("cuts a kept finding's long sentence to MAX_FINDING_CHARS", () => {
    const tree = makeTree({ "long.html": page(`<p>I found no ${"word ".repeat(400)}end.</p>`) });
    const temp = scratch();
    try {
      copyCheckReport(tree.root, { ci: false, tempDir: temp.root });
      const [folder] = readdirSync(temp.root);
      const text = readFileSync(join(temp.root, folder ?? "", "diagnostics.txt"), "utf8");
      const sentence = /sentence="([^"]*)"/.exec(text)?.[1] ?? "";
      expect(sentence.length).toBe(MAX_FINDING_CHARS + 1);
      expect(sentence.endsWith("…")).toBe(true);
    } finally {
      tree.cleanup();
      temp.cleanup();
    }
  });

  it("passes a clean site and writes no diagnostics file", () => {
    const clean = makeTree({ "index.html": page("<p>Clean.</p>") });
    const temp = scratch();
    try {
      expect(copyCheckReport(clean.root, { ci: false, tempDir: temp.root })).toEqual({
        lines: ["copy-check: 1 built page(s) read, 0 finding(s), 0 unread"],
        exitCode: 0,
      });
      expect(readdirSync(temp.root)).toEqual([]);
    } finally {
      clean.cleanup();
      temp.cleanup();
    }
  });

  it("refuses to write diagnostics inside the built site or repository checkout, even through a symlink (security-sol P2)", () => {
    const tree = failingSite();
    const repo = scratch();
    const linkHost = scratch();
    const nested = join(tree.root, "nested");
    const repoSub = join(repo.root, "apps", "web", "dist", "client");
    const toSite = join(linkHost.root, "to-site");
    const toRepo = join(linkHost.root, "to-repo");
    const checkoutDir = fileURLToPath(new URL("../../..", import.meta.url));
    mkdirSync(nested, { recursive: true });
    mkdirSync(repoSub, { recursive: true });
    symlinkSync(nested, toSite);
    symlinkSync(repoSub, toRepo);
    try {
      for (const tempDir of [tree.root, nested, toSite, repo.root, repoSub, toRepo]) {
        expect(() => copyCheckReport(tree.root, { ci: false, tempDir, repoRoot: repo.root })).toThrow(
          /must not be inside/,
        );
      }
      expect(readdirSync(nested)).toEqual([]);
      expect(readdirSync(repoSub)).toEqual([]);
      expect(readdirSync(tree.root).filter((name) => name.startsWith("cj-copy-check-"))).toEqual([]);
      // And through the default repoRoot (the real checkout) when repoRoot is omitted.
      expect(() => copyCheckReport(tree.root, { ci: false, tempDir: checkoutDir })).toThrow(/must not be inside/);
      // Through the CLI boundary, the refusal prints only the fixed line and exits 1.
      const printed: string[] = [];
      expect(runCopyCheck(tree.root, { ci: false, tempDir: toSite, repoRoot: repo.root }, (l) => printed.push(l))).toBe(
        1,
      );
      expect(printed).toEqual([COPY_CHECK_SCAN_FAILED]);
    } finally {
      tree.cleanup();
      repo.cleanup();
      linkHost.cleanup();
    }
  });
});

describe("runCopyCheck: the standalone command's boundary (security review r5, P3)", () => {
  it("prints a fixed message and exits 1 when the scan throws, without the error's path or stack", () => {
    const temp = makeTree({});
    const missing = join(temp.root, "private-name", "dist");
    try {
      for (const ci of [true, false]) {
        const printed: string[] = [];
        const code = runCopyCheck(missing, { ci, tempDir: temp.root }, (line) => printed.push(line));
        expect(code).toBe(1);
        expect(printed).toEqual([COPY_CHECK_SCAN_FAILED]);
        expect(printed.join("\n").includes("private-name"), "the error's path reached the log").toBe(false);
      }
    } finally {
      temp.cleanup();
    }
  });

  it("prints the report and returns its exit code when the scan completes", () => {
    const clean = makeTree({ "index.html": page("<p>Clean.</p>") });
    try {
      const printed: string[] = [];
      expect(runCopyCheck(clean.root, { ci: true }, (line) => printed.push(line))).toBe(0);
      expect(printed).toEqual(["copy-check: 1 built page(s) read, 0 with a finding, 0 unread"]);
    } finally {
      clean.cleanup();
    }
  });
});

describe("inCi", () => {
  it.each([
    [{ CI: "true" }, true],
    [{ CI: "1" }, true],
    [{ CI: "" }, false],
    [{}, false],
  ])("reads %j as %s", (vars, expected) => {
    expect(inCi(vars)).toBe(expected);
  });
});
