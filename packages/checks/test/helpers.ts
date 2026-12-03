import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
import { walk, withParsedFiles } from "../src/parse.ts";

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

/** What `findRegexes` reports about a module: its regular-expression literals, and each pattern it builds at run time. */
export interface RegexUses {
  /** Every regular-expression literal, flags included, in source order. */
  literals: string[];
  /**
   * The source text of each `RegExp(…)` or `new RegExp(…)`, and of each `.search`, `.match` or `.matchAll` call whose
   * pattern is not a regular expression this module spells out: a string there is compiled as a pattern.
   */
  built: string[];
}

/** The methods that compile a string argument into a regular expression. */
const COMPILING_METHODS = new Set(["search", "match", "matchAll"]);

const unwrap = (node: Node): Node => (isParenthesizedExpression(node) ? unwrap(node.expression) : node);

/** The name a callee is reached by: `RegExp`, `globalThis.RegExp`, `text.search`, `text["search"]`. */
function calleeName(node: Node): string | undefined {
  if (isIdentifier(node)) return node.text;
  if (isPropertyAccessExpression(node)) return node.name.text;
  if (isElementAccessExpression(node)) {
    const key = unwrap(node.argumentExpression);
    if (isStringLiteral(key) || isNoSubstitutionTemplateLiteral(key)) return key.text;
  }
  return undefined;
}

/**
 * Finds the regular expressions in a TypeScript module's source with TypeScript's own parser, so a literal is found
 * wherever it stands (after `=>`, `+` or `case`, inside a template placeholder) and none is read out of a comment, a
 * string, a template or a division. A pattern a call compiles at run time is listed in `built` unless its argument is a
 * regular-expression literal, or a name the module gives to one (a `const` initialised with a literal, a parameter typed
 * `RegExp`); names are matched across the module, not by scope. Both lists are in source order.
 */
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
          // A bare `search(…)` is a function of the module's own, not the string method.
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
