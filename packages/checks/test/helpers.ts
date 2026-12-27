import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { CallExpression, Node } from "typescript/unstable/ast";
import {
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isNewExpression,
  isNoSubstitutionTemplateLiteral,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isRegularExpressionLiteral,
  isStringLiteral,
  isTypeReferenceNode,
  isVariableDeclaration,
} from "typescript/unstable/ast/is";
import { readCatalogue } from "../../pipeline/src/catalogue.ts";
import { walk, withParsedFiles } from "../src/parse.ts";

export function makeTree(files: Record<string, string | Uint8Array>): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "cj-checks-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export function contentPages(root: string): string[] {
  const articles = join(root, "content/materials/articles");
  if (!existsSync(articles)) return [];
  const sheets = readdirSync(articles)
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.slice(0, -".md".length))
    .sort();
  const file = (id: string) =>
    id === "index" ? "fabrics.html" : id === "glossary" ? "glossary.html" : `fabrics/${id}.html`;
  return [...sheets.map(file), "about.html", "sources.html", "sources/makers.html"];
}

export function sourcePages(root: string): string[] {
  const models = readCatalogue(root).map((model) => model.slug);
  return ["backpacks/uhmwpe.html", ...models.map((id) => `bags/${id}.html`), ...contentPages(root), "404.html"];
}

const builtPages = new Map<string, string[]>();

/** Below the 60 s hooks that call `builtPageFiles`: a hook's own timeout cannot interrupt `spawnSync`. */
const PAGE_LIST_TIMEOUT_MS = 45_000;

/**
 * Every page file the build emits, from the build's own page list (`apps/web/build/page-files.ts`), without building.
 * Run as a child process because the build code belongs to another TypeScript project.
 */
export function builtPageFiles(root: string, timeout = PAGE_LIST_TIMEOUT_MS): string[] {
  const known = builtPages.get(root);
  if (known) return known;
  const dir = mkdtempSync(join(tmpdir(), "cj-checks-pages-"));
  try {
    const out = join(dir, "pages.json");
    const run = spawnSync("bun", [join(root, "apps/web/build/page-files.ts"), out], {
      cwd: root,
      encoding: "utf8",
      timeout,
      killSignal: "SIGKILL",
      maxBuffer: 16 * 1024 * 1024,
    });
    if (run.error || run.status !== 0) {
      const reasons = [
        run.error?.message,
        run.signal && `signal ${run.signal}`,
        run.status !== null && `status ${run.status}`,
        run.stderr?.trim(),
      ].filter(Boolean);
      throw new Error(`the build's page list could not be read:\n${reasons.join("\n")}`, { cause: run.error });
    }
    const files = (JSON.parse(readFileSync(out, "utf8")) as string[]).sort((a, b) => a.localeCompare(b));
    builtPages.set(root, files);
    return files;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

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

export interface RegexUses {
  literals: string[];
  built: string[];
}

const COMPILING_METHODS = new Set(["search", "match", "matchAll"]);

const unwrap = (node: Node): Node => (isParenthesizedExpression(node) ? unwrap(node.expression) : node);

function calleeName(node: Node): string | undefined {
  if (isIdentifier(node)) return node.text;
  if (isPropertyAccessExpression(node)) return node.name.text;
  if (isElementAccessExpression(node)) {
    const key = unwrap(node.argumentExpression);
    if (isStringLiteral(key) || isNoSubstitutionTemplateLiteral(key)) return key.text;
  }
  return undefined;
}

export function findRegexes(text: string): RegexUses {
  const file = "__cj_checks_regexes__.ts";
  const [uses] = withParsedFiles(
    "/__cj_checks__",
    [file],
    (_file, source) => {
      const spelled = new Set<string>();
      const literals: string[] = [];
      const calls: CallExpression[] = [];
      const built: Node[] = [];
      const textOf = (node: Node) => text.slice(node.getStart(source), node.end);
      walk(source, (node) => {
        if (isRegularExpressionLiteral(node)) {
          literals.push(textOf(node));
        } else if (isVariableDeclaration(node) && isIdentifier(node.name) && node.initializer) {
          if (isRegularExpressionLiteral(unwrap(node.initializer))) spelled.add(node.name.text);
        } else if (isParameterDeclaration(node) && isIdentifier(node.name) && node.type) {
          const type = node.type;
          if (isTypeReferenceNode(type) && isIdentifier(type.typeName) && type.typeName.text === "RegExp") {
            spelled.add(node.name.text);
          }
        } else if (isCallExpression(node) || isNewExpression(node)) {
          const callee = unwrap(node.expression);
          const name = calleeName(callee);
          if (name === "RegExp") built.push(node);
          else if (isCallExpression(node) && !isIdentifier(callee) && COMPILING_METHODS.has(name ?? ""))
            calls.push(node);
        }
      });
      for (const node of calls) {
        const argument = node.arguments[0];
        const pattern = argument === undefined ? undefined : unwrap(argument);
        const isSpelled =
          pattern !== undefined &&
          (isRegularExpressionLiteral(pattern) || (isIdentifier(pattern) && spelled.has(pattern.text)));
        if (!isSpelled) built.push(node);
      }
      return { literals, built: built.sort((a, b) => a.pos - b.pos).map(textOf) };
    },
    { [file]: text },
  );
  return uses ?? { literals: [], built: [] };
}
