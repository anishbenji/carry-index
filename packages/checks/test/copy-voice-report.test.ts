import { describe, expect, it } from "vitest";
import { copyVoiceReport, inCi } from "../src/copy-voice-report.ts";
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

describe("copyVoiceReport in CI: counts only, as the log is public (security review P1)", () => {
  it("fails without printing any page's name or text", () => {
    const tree = failingSite();
    try {
      const report = copyVoiceReport(tree.root, { ci: true });
      expect(report.exitCode).toBe(1);
      expect(report.lines).toEqual([
        "copy-voice: 3 built page(s) read, 1 with a finding, 1 unread",
        "FAIL copy-voice: page names and text are not printed in CI; run `bun run copy-voice` locally",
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
      expect(copyVoiceReport(clean.root, { ci: true })).toEqual({
        lines: ["copy-voice: 1 built page(s) read, 0 with a finding, 0 unread"],
        exitCode: 0,
      });
      expect(copyVoiceReport(empty.root, { ci: true }).exitCode).toBe(1);
    } finally {
      clean.cleanup();
      empty.cleanup();
    }
  });
});

describe("copyVoiceReport on a local run: the detail needed for the fix", () => {
  it("prints each finding's file, phrase and sentence, and each unread page", () => {
    const tree = failingSite();
    try {
      expect(copyVoiceReport(tree.root, { ci: false })).toEqual({
        lines: [
          'FAIL fabrics/private-name.html: "I found no" in: I found no reply from person@example.com about it.',
          "FAIL broken.html: a built page that could not be read, so it went unchecked",
          "copy-voice: 3 built page(s) read, 1 finding(s), 1 unread",
        ],
        exitCode: 1,
      });
    } finally {
      tree.cleanup();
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
