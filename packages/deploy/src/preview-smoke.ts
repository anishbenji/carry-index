import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { get } from "node:http";
import { get as secureGet } from "node:https";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { BACKPACK_FALLBACK_FILE } from "./allow-list.ts";
import { headerValues, REQUIRED_HEADERS } from "./headers.ts";
import { redirectsValid } from "./redirects.ts";
import { PREVIEW_SITE } from "./workers.ts";

const pages = ["/", "/bags", "/backpacks", "/backpacks/uhmwpe", "/bags/aer-city-pack-2", "/fabrics/ultra"];
const built = (dir: string, path: string) => existsSync(join(dir, `${path.slice(1)}.html`));
const combinedLists = (dir: string) => ["/slings", "/pouches"].filter((path) => built(dir, path));
/** The numbered and comparison pages this build has, for every list. */
const fallbackPages = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => BACKPACK_FALLBACK_FILE.test(file))
    .map((file) => `/${file.slice(0, -".html".length)}`);
function builtPages(dir: string) {
  return [...pages, ...combinedLists(dir), ...fallbackPages(dir)];
}
export function previewNoindex(dir: string, subdomain: string | undefined): boolean {
  if (!subdomain || !/^[a-z0-9-]+$/.test(subdomain)) return false;
  const rules = readFileSync(join(dir, "_headers"), "utf8");
  const origin = `https://${PREVIEW_SITE.name}.${subdomain}.workers.dev`;
  return builtPages(dir).every((path) => {
    const values = headerValues(rules, origin + path, "x-robots-tag");
    return values.length === 1 && values[0] === "noindex";
  });
}

function redirectRules(text: string): string[] {
  if (!redirectsValid(text)) throw new Error("invalid redirects");
  return text
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/\s+#.*$/, "")
        .replace(/\s+/g, " "),
    )
    .filter((rule) => rule && !rule.startsWith("#"));
}

type Read = (url: URL) => Promise<Response>;

// Local workerd needs the workers.dev Host header to exercise the host-scoped noindex rule.
function request(url: URL, port?: number): Promise<Response> {
  return new Promise((resolve, reject) => {
    const receive = (reply: IncomingMessage) => {
      const chunks: Buffer[] = [];
      reply.on("data", (chunk: Buffer) => chunks.push(chunk));
      reply.on("error", reject);
      reply.on("end", () => {
        const headers = new Headers();
        for (const [key, values] of Object.entries(reply.headersDistinct)) {
          for (const value of values ?? []) headers.append(key, value);
        }
        resolve(new Response(Buffer.concat(chunks), { status: reply.statusCode ?? 500, headers }));
      });
    };
    const signal = AbortSignal.timeout(10_000);
    const req = port
      ? get(
          { hostname: "127.0.0.1", port, path: url.pathname + url.search, headers: { host: url.host }, signal },
          receive,
        )
      : secureGet(url, { signal }, receive);
    req.on("error", reject);
  });
}

export async function smoke(dir: string, origin: string, read: Read, mainRedirects: string): Promise<number> {
  const rules = readFileSync(join(dir, "_headers"), "utf8");
  const redirects = readFileSync(join(dir, "_redirects"), "utf8");
  const rulesToCheck = redirectRules(redirects);
  const present = new Set(rulesToCheck);
  const retired = new Set<string>();
  // A list that grows again replaces the redirects it had while it was short with the pages themselves.
  for (const path of fallbackPages(dir)) {
    const [, list, page] = BACKPACK_FALLBACK_FILE.exec(`${path.slice(1)}.html`) ?? [];
    for (const slash of ["", "/"]) retired.add(`${path}${slash} /${list}${page === "compare" ? "#table" : ""} 302`);
  }
  if (builtPages(dir).includes("/slings")) {
    for (const slash of ["", "/"]) {
      retired.add(`/slings${slash} /bags#slings 302`);
      retired.add(`/crossbodies${slash} /bags#crossbodies 302`);
      if (
        !present.has(`/crossbodies${slash} /slings#type=crossbody 302`) ||
        rulesToCheck.some((rule) => rule.startsWith(`/slings${slash} `))
      )
        throw new Error("invalid combined listing redirects");
    }
    const url = new URL("/slings/?preview=1&check=2", origin);
    const reply = await read(url);
    const location = reply.headers.get("location");
    url.pathname = "/slings";
    if (reply.status !== 307 || !location || new URL(location, origin).href !== url.href)
      throw new Error("invalid listing slash redirect");
  } else if (rulesToCheck.some((rule) => rule.includes(" /slings#type="))) throw new Error("missing combined listing");
  if (redirectRules(mainRedirects).some((rule) => !present.has(rule) && !retired.has(rule)))
    throw new Error("missing short-address redirect from main");
  for (const path of builtPages(dir)) {
    const url = new URL(path, origin);
    const response = await read(url);
    const file = join(dir, path === "/" ? "index.html" : `${path}.html`);
    if (response.status !== 200 || !readFileSync(file).equals(Buffer.from(await response.arrayBuffer()))) {
      throw new Error(`${path} did not serve this build`);
    }
    for (const name of REQUIRED_HEADERS) {
      const expected = headerValues(rules, url.href, name);
      if (expected.length !== 1 || response.headers.get(name) !== expected[0]) throw new Error(`${path} wrong ${name}`);
    }
    if (response.headers.get("x-robots-tag") !== "noindex") throw new Error(`${path} missing exact noindex`);
    if (path === "/bags" && !readFileSync(file, "utf8").includes('id="backpacks"')) {
      throw new Error("missing /bags#backpacks target");
    }
  }

  let count = 0;
  for (const rule of rulesToCheck) {
    const [from = "", to = "", status] = rule.split(/\s+/);
    const url = new URL(from, origin);
    const target = new URL(to, origin);
    if (url.origin !== origin || target.origin !== origin) throw new Error("off-site redirect");
    url.search = "?preview=1&check=2";
    if (!target.search) target.search = url.search;
    const response = await read(url);
    const location = response.headers.get("location");
    if (response.status !== Number(status) || !location || new URL(location, origin).href !== target.href) {
      throw new Error(`redirect ${count + 1} failed`);
    }
    count++;
  }

  for (const list of ["/backpacks", ...combinedLists(dir)]) {
    let next = 2;
    while (built(dir, `${list}/page/${next}`) || redirects.includes(`${list}/page/${next} `)) next++;
    const missing = await read(new URL(`${list}/page/${next}`, origin));
    if (missing.status !== 404) throw new Error("past-end page did not return 404");
  }
  return count;
}

if (import.meta.main) {
  const [, , dir, local] = process.argv;
  const subdomain = local ? "example" : process.env.PREVIEW_SUBDOMAIN;
  if (!dir || !subdomain || !/^[a-z0-9-]+$/.test(subdomain) || (local && !/^\d{4,5}$/.test(local))) {
    throw new Error("expected site directory and PREVIEW_SUBDOMAIN or local port");
  }
  const origin = `https://${PREVIEW_SITE.name}.${subdomain}.workers.dev`;
  const mainRedirects = local ? "" : process.env.MAIN_REDIRECTS;
  if (mainRedirects === undefined) throw new Error("missing main redirect baseline");
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      const count = await smoke(dir, origin, (url) => request(url, Number(local)), mainRedirects);
      console.log(
        `Preview passed on ${origin} (${builtPages(dir).length} pages, noindex, ${count} redirects, fragment, past-end 404)`,
      );
      break;
    } catch (error) {
      if (local || Date.now() >= deadline) throw error;
      await delay(3000);
    }
  }
}
