import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { help, words } from "./fit-labels.ts";

export function fitAssets(path: string, css: { summary: string; rules: string }) {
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
    const digest = hash.toString("base64");
    const file = `assets/${kind}-${hash.toString("hex")}.json`;
    files.set(file, text);
    return { url: `/${file}`, integrity: `sha256-${digest}`, digest };
  }
  const { url, integrity } = asset("rules", { help, css: css.rules });
  const summary = asset("summary", { css: css.summary, words, rules: { url, integrity } });
  return { files, summary };
}
