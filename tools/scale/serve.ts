/** Serves a built site over HTTP/2 as the edge does: Brotli 4, the site's own `_headers`, no trailing `.html`. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createSecureServer } from "node:http2";
import { extname, join, resolve } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml",
  ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".xml": "application/xml",
};
const root = resolve(import.meta.dirname, "../..");
export async function serve(site: string): Promise<{ origin: string; close: () => void }> {
  const keys = join(root, ".scale/tls");
  if (!existsSync(join(keys, "key.pem"))) {
    mkdirSync(keys, { recursive: true });
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=localhost",
      "-keyout", join(keys, "key.pem"), "-out", join(keys, "cert.pem")], { stdio: "ignore" });
  }
  const headers = readFileSync(join(site, "_headers"), "utf8").split(/\n(?=\/)/).flatMap((block) => {
    const [path = "", ...lines] = block.split("\n");
    if (!path.startsWith("/")) return [];
    const set = lines.filter((line) => /^\s+[\w-]+:/.test(line)).map((line) => {
      const at = line.indexOf(":");
      return [line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim()] as const;
    });
    return [{ prefix: path.replace(/\*$/, ""), set }];
  });
  const cache = new Map<string, { body: Buffer; encoded: boolean; etag: string }>();
  const server = createSecureServer({ key: readFileSync(join(keys, "key.pem")), cert: readFileSync(join(keys, "cert.pem")) });
  server.on("stream", (stream, request) => {
    const path = decodeURI((request[":path"] ?? "/").replace(/[?#].*$/, ""));
    const wanted = path === "/" ? "/index.html" : extname(path) ? path : `${path}.html`;
    let file = join(site, wanted);
    let status = 200;
    if (!file.startsWith(site) || !existsSync(file) || !statSync(file).isFile()) [file, status] = [join(site, "404.html"), 404];
    let entry = cache.get(file);
    if (!entry) {
      const raw = readFileSync(file);
      const encoded = !/\.(?:woff2|png|ico)$/.test(file);
      const body = encoded ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }) : raw;
      entry = { body, encoded, etag: `"${Bun.hash(raw).toString(36)}"` };
      cache.set(file, entry);
    }
    const out: Record<string, string | number> = { "cache-control": "public, max-age=0, must-revalidate" };
    for (const { prefix, set } of headers) if (path.startsWith(prefix)) for (const [name, value] of set) out[name] = value;
    if (status === 404) out["cache-control"] = "no-store";
    if (status === 200 && request["if-none-match"] === entry.etag) {
      stream.respond({ ...out, ":status": 304, etag: entry.etag });
      stream.end();
      return;
    }
    stream.respond({
      ...out, ":status": status, etag: entry.etag, "content-type": TYPES[extname(file)] ?? "text/plain",
      "content-length": entry.body.length, ...(entry.encoded && { "content-encoding": "br" }),
    });
    stream.end(entry.body);
  });
  server.on("sessionError", () => {});
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  return { origin: `https://127.0.0.1:${port}`, close: () => server.close() };
}
if (import.meta.main) console.log((await serve(resolve(process.argv[2] ?? "apps/web/dist/client"))).origin);
