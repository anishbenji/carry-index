import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { help, words } from "./fit-labels.ts";

export function fitAssets(path: string, css: string) {
  const files = new Map<string, string>();
  function asset(kind: string, extra: object) {
    const dir = `${path}.fit`;
    const names = readdirSync(dir).filter((n) => n.startsWith(`${kind}-`));
    if (names.length !== 1) throw new Error(`Expected one ${kind}`);
    const bytes = readFileSync(join(dir, names[0] as string), "utf8");
    if (names[0] !== `${kind}-${createHash("sha256").update(bytes).digest("hex")}.json`)
      throw new Error(`Invalid ${kind}`);
    const data = JSON.parse(bytes);
    const text = JSON.stringify({ ...extra, ...(kind === "rules" ? data : { models: data }) });
    const hash = createHash("sha256").update(text).digest();
    const file = `assets/${kind}-${hash.toString("hex")}.json`;
    files.set(file, text);
    return { url: `/${file}`, integrity: `sha256-${hash.toString("base64")}` };
  }
  const summary = asset("summary", { css, words, rules: asset("rules", { help }) });
  return { files, summary };
}
