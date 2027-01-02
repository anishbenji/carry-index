// Run after adding bags: `bun apps/web/build/add-further-pages.ts` writes the address of each further page they bring to
// a list already published. The build never does this itself, since it would then approve its own pages.
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import { withFurtherPages } from "./further-pages.ts";
import { loadSite, siteInputs } from "./load-site.ts";

const app = resolve(import.meta.dirname, "..");
const repo = resolve(app, "../..");
const ADDRESSES = "published-addresses.json";

const published: unknown = JSON.parse(inputReader(repo, "data").read(ADDRESSES));
if (!Array.isArray(published) || !published.every((address) => typeof address === "string"))
  throw new Error(`data/${ADDRESSES} is not a list of addresses`);
const { pages } = loadSite(siteInputs(repo), join(app, "dist/addresses.catalogue.json"));
const { addresses, added, left } = withFurtherPages(published, pages);
if (added.length > 0) writeFileSync(join(repo, "data", ADDRESSES), `${JSON.stringify(addresses, null, 2)}\n`);
console.log(added.length > 0 ? `Added: ${added.join(", ")}` : "No further page needs a line.");
if (left.length > 0) {
  console.error(`Not added, as each is a new address and needs its own yes: ${left.join(", ")}`);
  process.exitCode = 1;
}
