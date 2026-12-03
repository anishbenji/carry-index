import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Creates a throwaway directory tree from a map of relative path to file content. */
export function makeTree(files: Record<string, string | Uint8Array>): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "cj-checks-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/**
 * Each unbounded quantifier (`*`, `+`, `{n,}`, greedy or lazy) in a regular expression's source, with the atom it
 * repeats: `\w*`, `.*`, `[^!?\n]*`, `(?:ab)+`. Escaped characters and characters inside a class are literals; bounded
 * forms (`?`, `{n}`, `{n,m}`) are left out.
 */
export function unboundedQuantifiers(source: string): string[] {
  const found: string[] = [];
  const groups: number[] = [];
  let atom = "";
  for (let i = 0; i < source.length; i++) {
    const c = source.charAt(i);
    if (c === "\\") {
      atom = source.slice(i, i + 2);
      i += 1;
    } else if (c === "[") {
      let j = i + 1;
      while (j < source.length && source.charAt(j) !== "]") j += source.charAt(j) === "\\" ? 2 : 1;
      atom = source.slice(i, j + 1);
      i = j;
    } else if (c === "(") {
      groups.push(i);
      atom = "";
    } else if (c === ")") {
      atom = source.slice(groups.pop() ?? 0, i + 1);
    } else if (c === "*" || c === "+") {
      found.push(`${atom}${c}`);
    } else if (c === "{" && /^\{\d+(?:,\d*)?\}/.test(source.slice(i))) {
      const range = /^\{\d+(?:,\d*)?\}/.exec(source.slice(i))?.[0] ?? "";
      if (range.endsWith(",}")) found.push(`${atom}${range}`);
      i += range.length - 1;
    } else {
      atom = c;
    }
  }
  return found;
}

/**
 * Every regular-expression literal in a TypeScript module's source, flags included, in source order. Comments, string
 * and template literals are skipped; a `/` opens a literal where an expression starts (after `(`, `,`, `=`, `:`, `[`,
 * `!`, `&`, `|`, `?`, `{`, `}`, `;`, `return`, or at the start of the source) and is division otherwise.
 */
export function regexLiterals(source: string): string[] {
  const found: string[] = [];
  let before = "";
  for (let i = 0; i < source.length; i++) {
    const c = source.charAt(i);
    const next = source.charAt(i + 1);
    if (c === "/" && next === "/") {
      i = source.indexOf("\n", i);
      if (i === -1) break;
    } else if (c === "/" && next === "*") {
      i = source.indexOf("*/", i + 2) + 1;
      if (i === 0) break;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < source.length && source.charAt(j) !== c) j += source.charAt(j) === "\\" ? 2 : 1;
      i = j;
      before = c;
    } else if (c === "/" && (before === "" || "(,=:[!&|?{};".includes(before) || /\breturn$/.test(before))) {
      let j = i + 1;
      let inClass = false;
      while (j < source.length && (inClass || source.charAt(j) !== "/")) {
        if (source.charAt(j) === "\\") j += 1;
        else if (source.charAt(j) === "[") inClass = true;
        else if (source.charAt(j) === "]") inClass = false;
        j += 1;
      }
      while (/[a-z]/.test(source.charAt(j + 1))) j += 1;
      found.push(source.slice(i, j + 1));
      i = j;
      before = "/";
    } else if (/\w/.test(c)) {
      before = /\w$/.test(before) ? `${before}${c}` : c;
    } else if (!/\s/.test(c)) {
      before = c;
    }
  }
  return found;
}
