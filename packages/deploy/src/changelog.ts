/**
 * Release notes (AGENTS.md, "Changelog"). A pull request never writes a numbered release: it adds one note file to
 * `docs/changes/`, so two pull requests never touch the same lines. After deploys, `bun run changelog:release`
 * (src/changelog-cli.ts) reads which `deploy-public` run attempts put a build live and folds each note into the
 * first release whose commit contains it. Everything here is pure: the caller supplies the changelog text, the
 * deployed attempts, the first-parent history of main and the note files.
 */

export const REPO = "anishbenji/carry-index";
const RUNS_URL = `https://github.com/${REPO}/actions/runs`;
const COMPARE_URL = `https://github.com/${REPO}/compare`;

/** The Keep a Changelog sections the site's notes use, in that format's order (Deprecated is not one). */
export const SECTIONS = ["Added", "Changed", "Removed", "Fixed", "Security"] as const;
type Section = (typeof SECTIONS)[number];

export const NO_CHANGE = "No change to the site.";

/** One note file, parsed: detail paragraphs (with any leading no-change line removed) and list items per section. */
export interface Notes {
  readonly prose: readonly string[];
  readonly sections: Readonly<Partial<Record<Section, readonly string[]>>>;
}

export interface RunAttempt {
  readonly runId: number;
  readonly attempt: number;
}

/** A `deploy-public` run attempt whose production deploy step succeeded: a release (AGENTS.md, "Changelog"). */
export interface DeployAttempt extends RunAttempt {
  readonly headSha: string;
  /** When the production deploy step finished, as an ISO instant. */
  readonly deployedAt: string;
}

export interface PendingFragment {
  /** The note file's name within `docs/changes/`. */
  readonly file: string;
  /** The commit on main that added the file, or null while the file is not on main. */
  readonly commit: string | null;
  readonly notes: Notes;
}

export interface ReleaseRecord {
  readonly version: string;
  readonly date: string;
  readonly n: number;
  readonly run: RunAttempt | null;
}

export interface PlannedRelease {
  readonly version: string;
  readonly attempt: DeployAttempt;
  /** Note files folded into this release, to be deleted. */
  readonly files: readonly string[];
  /** Commits in this release (after the previous one's) that added no note file. */
  readonly unnoted: readonly string[];
  /** The release's section, ending in one newline. */
  readonly entry: string;
  /** Its link reference line. */
  readonly link: string;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** The IST calendar date and HH:MM of an instant; India keeps UTC+05:30 all year. */
export function istParts(iso: string): { date: string; time: string } {
  const ms = Date.parse(iso);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(iso) || Number.isNaN(ms)) {
    throw new Error(`changelog: "${iso}" is not a time in UTC`);
  }
  const shifted = new Date(ms + IST_OFFSET_MS).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

const HEADING = /^#{1,6}\s/;
const SECTION_HEADING = new RegExp(`^### (${SECTIONS.join("|")})$`);

/**
 * Splits a note into blocks at blank lines, with every heading line a block of its own, so a heading written
 * straight under an item is still seen as a heading.
 */
function blocks(text: string): string[][] {
  const result: string[][] = [];
  let block: string[] = [];
  const close = (): void => {
    if (block.length > 0) result.push(block);
    block = [];
  };
  for (const line of text.split("\n")) {
    if (line.trim() === "") {
      close();
    } else if (HEADING.test(line)) {
      close();
      result.push([line.trimEnd()]);
    } else {
      block.push(line.trimEnd());
    }
  }
  close();
  return result;
}

/**
 * Parses one note file. It is either prose that starts with "No change to the site." (nothing a reader sees
 * changed), or `### <Section>` lists with optional context prose above them. Every line is checked: any other
 * heading, or a line in a section that is neither a `- ` item nor an indented continuation of one, is refused, so a
 * malformed note stops the release instead of reaching the changelog.
 */
export function parseFragment(file: string, text: string): Notes {
  const fail = (why: string): never => {
    throw new Error(`changelog: docs/changes/${file}: ${why}`);
  };
  const prose: string[] = [];
  const sections: Partial<Record<Section, string[]>> = {};
  let current: Section | null = null;
  let saysNoChange = false;
  for (const block of blocks(text.replace(/\r\n/g, "\n"))) {
    const first = block[0] ?? "";
    if (HEADING.test(first)) {
      const name = SECTION_HEADING.exec(first)?.[1] as Section | undefined;
      if (!name) fail(`"${first}" is not one of ${SECTIONS.map((s) => `### ${s}`).join(", ")}`);
      current = name as Section;
      if (sections[current]) fail(`### ${current} appears twice`);
      sections[current] = [];
      continue;
    }
    if (current) {
      if (!first.startsWith("- ") || block.some((line) => !line.startsWith("- ") && !/^\s+\S/.test(line))) {
        fail(`under ### ${current}, every line must be a "- " item or an indented continuation of one`);
      }
      sections[current]?.push(block.join("\n"));
      continue;
    }
    const paragraph = block.join("\n");
    if (prose.length === 0 && !saysNoChange && paragraph.startsWith(NO_CHANGE)) {
      saysNoChange = true;
      const detail = paragraph.slice(NO_CHANGE.length).trim();
      if (detail !== "") prose.push(detail);
      continue;
    }
    prose.push(paragraph);
  }
  const named = Object.entries(sections) as [Section, string[]][];
  for (const [name, items] of named) {
    if (items.length === 0) fail(`### ${name} is empty`);
  }
  if (named.length === 0 && !saysNoChange) {
    fail(`a note with no ### section must start with "${NO_CHANGE}"`);
  }
  if (named.length > 0 && saysNoChange) fail(`says "${NO_CHANGE}" but lists changes`);
  return { prose, sections };
}

/** One release's notes from its note files, in the order given. */
export function combineNotes(notes: readonly Notes[]): string {
  const prose = notes.flatMap((n) => n.prose);
  const parts: string[] = [];
  for (const name of SECTIONS) {
    const items = notes.flatMap((n) => n.sections[name] ?? []);
    if (items.length > 0) parts.push(`### ${name}\n\n${items.join("\n")}`);
  }
  if (parts.length > 0) return [...prose, ...parts].join("\n\n");
  const [first, ...rest] = prose;
  return [first === undefined ? NO_CHANGE : `${NO_CHANGE} ${first}`, ...rest].join("\n\n");
}

const RELEASE_HEADING = /^## \[(\d{4})\.(\d{2})\.(\d{2})\.(\d+)\] - (\d{4}-\d{2}-\d{2})$/;
const DEPLOYED = /^Deployed \d{2}:\d{2} IST\b.*$/m;
const RUN_LINK =
  /^Deployed \d{2}:\d{2} IST \(\[run\]\(https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/(\d+)(?:\/attempts\/(\d+))?\)\)/;

/**
 * Reads the numbered releases, newest first. Refuses a changelog with no `## [Unreleased]` section, or with a
 * numbered release that has no "Deployed HH:MM IST" line: only the release step writes numbered entries, each from a
 * deploy that happened. The oldest entries' Deployed lines link no run; their `run` is null.
 */
export function parseChangelog(text: string): { releases: ReleaseRecord[] } {
  const lines = text.split("\n");
  if (!lines.includes("## [Unreleased]")) throw new Error("changelog: CHANGELOG.md has no ## [Unreleased] section");
  const releases: ReleaseRecord[] = [];
  let start = -1;
  const finish = (end: number): void => {
    if (start < 0) return;
    const match = RELEASE_HEADING.exec(lines[start] ?? "");
    if (!match) return;
    const [, y, m, d, n, date] = match;
    const version = `${y}.${m}.${d}.${n}`;
    if (date !== `${y}-${m}-${d}`) throw new Error(`changelog: release ${version} is dated ${date}`);
    const deployed = DEPLOYED.exec(lines.slice(start + 1, end).join("\n"));
    if (!deployed) {
      throw new Error(
        `changelog: release ${version} has no "Deployed HH:MM IST" line; notes go in docs/changes/ until the release step numbers them`,
      );
    }
    const run = RUN_LINK.exec(deployed[0]);
    releases.push({
      version,
      date: date ?? "",
      n: Number(n),
      run: run ? { runId: Number(run[1]), attempt: run[2] === undefined ? 1 : Number(run[2]) } : null,
    });
  };
  lines.forEach((line, index) => {
    if (line.startsWith("## ")) {
      finish(index);
      start = index;
    }
  });
  finish(lines.length);
  return { releases };
}

const key = (run: RunAttempt): string => `${run.runId}/${run.attempt}`;
const short = (commit: string): string => commit.slice(0, 7);

/**
 * The releases since the changelog's newest one, oldest first. `attempts` must include the newest recorded release's
 * attempt (its commit is where the next release's comparison starts); `mainCommits` is main's first-parent history,
 * oldest first.
 */
export function planReleases(input: {
  changelog: string;
  attempts: readonly DeployAttempt[];
  mainCommits: readonly string[];
  fragments: readonly PendingFragment[];
}): PlannedRelease[] {
  const { releases } = parseChangelog(input.changelog);
  const newest = releases[0];
  if (!newest?.run) throw new Error("changelog: CHANGELOG.md has no release to continue from");
  const recorded = new Set(releases.flatMap((r) => (r.run ? [key(r.run)] : [])));
  const newestKey = key(newest.run);
  const cutoff = input.attempts.find((a) => key(a) === newestKey);
  if (!cutoff) {
    throw new Error(
      `changelog: the fetched deploys do not include run ${newest.run.runId} attempt ${newest.run.attempt}, the last recorded release (${newest.version})`,
    );
  }
  const position = new Map(input.mainCommits.map((commit, index) => [commit, index]));
  const indexOf = (commit: string): number => {
    const index = position.get(commit);
    if (index === undefined) {
      throw new Error(`changelog: deployed commit ${commit} is not on main (fetch origin first)`);
    }
    return index;
  };
  let previousIndex = indexOf(cutoff.headSha);
  for (const fragment of input.fragments) {
    const at = fragment.commit === null ? undefined : position.get(fragment.commit);
    if (at !== undefined && at <= previousIndex) {
      throw new Error(
        `changelog: docs/changes/${fragment.file} came with ${short(fragment.commit ?? "")}, which shipped by ${newest.version}; fold it in by hand`,
      );
    }
  }

  const pending = input.fragments
    .flatMap((f) => {
      const at = f.commit === null ? undefined : position.get(f.commit);
      return at === undefined ? [] : [{ fragment: f, at }];
    })
    .sort((a, b) => a.at - b.at || a.fragment.file.localeCompare(b.fragment.file));
  const noted = new Set(pending.map((p) => p.fragment.commit));
  const lastN = new Map<string, number>();
  for (const r of releases) lastN.set(r.date, Math.max(lastN.get(r.date) ?? 0, r.n));

  const fresh = input.attempts
    .filter((a) => !recorded.has(key(a)) && Date.parse(a.deployedAt) > Date.parse(cutoff.deployedAt))
    .sort((a, b) => Date.parse(a.deployedAt) - Date.parse(b.deployedAt) || a.runId - b.runId || a.attempt - b.attempt);

  const planned: PlannedRelease[] = [];
  let previous = { sha: cutoff.headSha, version: newest.version };
  for (const attempt of fresh) {
    const headIndex = indexOf(attempt.headSha);
    const { date, time } = istParts(attempt.deployedAt);
    const n = (lastN.get(date) ?? 0) + 1;
    lastN.set(date, n);
    const version = `${date.replaceAll("-", ".")}.${n}`;
    const runUrl = `${RUNS_URL}/${attempt.runId}/attempts/${attempt.attempt}`;
    const deployed = `Deployed ${time} IST ([run](${runUrl}))`;
    const taken = pending.filter((p) => p.at <= headIndex);
    pending.splice(0, taken.length);
    const unnoted = input.mainCommits.slice(previousIndex + 1, headIndex + 1).filter((c) => !noted.has(c));
    const same = attempt.headSha === previous.sha;
    const body = same
      ? `${deployed}. A redeploy of the same commit as ${previous.version}; no change to the site.`
      : `${deployed}.\n\n${combineNotes(taken.map((p) => p.fragment.notes))}`;
    planned.push({
      version,
      attempt,
      files: taken.map((p) => p.fragment.file),
      unnoted,
      entry: `## [${version}] - ${date}\n\n${body}\n`,
      link: `[${version}]: ${same ? runUrl : `${COMPARE_URL}/${short(previous.sha)}...${short(attempt.headSha)}`}`,
    });
    previous = { sha: attempt.headSha, version };
    previousIndex = Math.max(previousIndex, headIndex);
  }
  return planned;
}

/** Writes planned releases (oldest first) into the changelog: entries under Unreleased, links above the old ones. */
export function applyReleases(changelog: string, releases: readonly PlannedRelease[]): string {
  const last = releases[releases.length - 1];
  if (!last) return changelog;
  const lines = changelog.split("\n");
  const newestFirst = [...releases].reverse();

  const firstLink = lines.findIndex((line) => /^\[\d{4}\.\d{2}\.\d{2}\.\d+\]: /.test(line));
  if (firstLink < 0) throw new Error("changelog: CHANGELOG.md has no release link references");
  const unreleasedLink = `[Unreleased]: ${COMPARE_URL}/${short(last.attempt.headSha)}...main`;
  const existing = lines.findIndex((line) => line.startsWith("[Unreleased]: "));
  const linkLines = [unreleasedLink, ...newestFirst.map((r) => r.link)];
  if (existing >= 0) {
    if (existing !== firstLink - 1) throw new Error("changelog: [Unreleased]: must sit just above the release links");
    lines.splice(existing, 1, ...linkLines);
  } else {
    lines.splice(firstLink, 0, ...linkLines);
  }

  const firstRelease = lines.findIndex((line) => RELEASE_HEADING.test(line));
  if (firstRelease < 0) throw new Error("changelog: CHANGELOG.md has no numbered release");
  lines.splice(firstRelease, 0, ...newestFirst.flatMap((r) => `${r.entry}\n`.split("\n").slice(0, -1)));
  return lines.join("\n");
}
