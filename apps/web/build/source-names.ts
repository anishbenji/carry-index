import { NAME_MARK } from "../../../packages/deploy/src/copy-voice.ts";

/** Every source name in the catalogue: each cited page there is an object with a name and an address. */
export function sourceNames(catalogue: unknown): ReadonlySet<string> {
  const names = new Set<string>();
  const walk = (value: unknown): void => {
    if (typeof value !== "object" || value === null) return;
    if ("name" in value && "url" in value && typeof value.name === "string") names.add(value.name);
    for (const inner of Object.values(value)) walk(inner);
  };
  walk(catalogue);
  return names;
}

// Any mention counts, in any case, as the check reads attribute names: one `MARKED` cannot read stops the build.
const MARK = new RegExp(NAME_MARK, "gi");
const MARKED = new RegExp(`\\s${NAME_MARK}(?:="")?(?:\\s[^<>]*)?>([^<]*)</`, "gi");

/** The page, or an error when it marks anything but a source's whole name: the mark relaxes the copy check. */
export function checkSourceNames(html: string, names: ReadonlySet<string>): string {
  const marked = [...html.matchAll(MARKED)].map((match) =>
    (match[1] ?? "").replaceAll("&lt;", "<").replaceAll("&amp;", "&"),
  );
  const wrong = marked.find((text) => !names.has(text));
  if (wrong !== undefined) throw new Error(`${NAME_MARK} is only for a source's name from the records, not "${wrong}"`);
  if (marked.length !== [...html.matchAll(MARK)].length)
    throw new Error(`${NAME_MARK} marks an element that holds more than a source's name`);
  return html;
}
