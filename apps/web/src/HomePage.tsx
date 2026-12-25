/// <reference types="vite/client" />

import type { PublicBuild, PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { ABOUT_PATH, COMPARE_FABRICS_PATH, FABRICS_PATH, fabricPath, GLOSSARY_PATH } from "./content-routes.ts";
import { NNBSP } from "./format.ts";
import { LANDING_DESCRIPTION, landingLineup } from "./landing.ts";
import { formatDate } from "./listing-view.ts";
import { curlyQuotes } from "./markdown.ts";
import { Length, Litres, Weight } from "./measures.tsx";
import type { Post } from "./notes.tsx";
import { BACKPACKS_PATH, bagPath, versionPath } from "./routes.ts";
import { formatPounds } from "./scripts/units.ts";
import { versionName } from "./view.ts";

// The front views signed off for this line-up. Their viewBoxes share a baseline and one SVG unit is 2 mm.
const drawings = import.meta.glob<string>("./landing-drawings/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});

// Keyed by version. An approval covers its scale and the caption the owner reviewed; null means no label is needed.
export const approvals: Readonly<
  Record<string, readonly [heightMm: number, caption: string | typeof versionName | null]>
> = {
  "momentum-backpack": [480, null],
  "city-backpack-15l-mono-shell-660d": [450, null],
  "matador-18l-personal-item-travel-pack-nylon-420d-recycled": [400, null],
  "able-carry-daybreaker-2-x-pac-vx21": [500, versionName],
  "bellroy-venture-grab-pack-27l-coated-baida-ripstop": [510, null],
  "almond-oak-25l-v2-nylon-420d-recycled": [430, null],
  "weigh-lighter-hugger-backpack-30l-weigh-darker": [520, null],
  "36l-ultra-dragonfly": [508, versionName],
  "superlite-backpack": [530, null],
};

export function approvedDrawing(slug: string, build: PublicBuild) {
  const approval = approvals[build.slug];
  const svg = drawings[`./landing-drawings/${slug}.svg`];
  if (!approval || !svg) return undefined;
  const [height, caption] = approval;
  if (height !== build.dimensionsMm?.height) return undefined;
  return { svg, caption: typeof caption === "function" ? caption(build) : caption };
}

function Lineup(props: { models: readonly PublicModel[] }) {
  const lineup = landingLineup(props.models, ({ model, build }) => approvedDrawing(model.slug, build) !== undefined);
  return (
    <Show when={lineup.groups.length > 0}>
      <section class="line" aria-labelledby="lineup">
        <h2 id="lineup">{lineup.heading}</h2>
        <div class="groups">
          <For each={lineup.groups}>
            {(group) => (
              <section>
                <h3>{group.label}</h3>
                {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the native list role with list-style: none. */}
                <ul role="list">
                  <For each={group.shown}>
                    {({ model, build }) => {
                      const drawing = approvedDrawing(model.slug, build);
                      if (!drawing) return;
                      const version = drawing.caption;
                      const height = build.dimensionsMm?.height;
                      const inches = build.dimensionsInches?.height;
                      const drop = build.weightGrams * 0.075 + 24;
                      return (
                        <li>
                          <a href={model.builds.length > 1 ? versionPath(model.slug, build.slug) : bagPath(model.slug)}>
                            <span class="cap">
                              {model.brand}{" "}
                              <b>
                                {model.name
                                  .replace(/\s+\d+(?:\.\d+)?L$/i, "")
                                  .replace(/^(\d+(?:\.\d+)?)L\s+/, (size, litres) =>
                                    Number(litres) === build.capacityLitres ? "" : size,
                                  )
                                  .replace(/^Momentum Backpack$/, "Momentum")}
                              </b>{" "}
                              {version ? `${version}, ` : ""}
                              <Litres l={build.capacityLitres} />
                              <Show when={height}>
                                {(mm) => (
                                  <span class="sr-only">
                                    {", "}
                                    <Length
                                      mm={mm()}
                                      converted={build.converted.dimensions}
                                      imperial={inches === undefined ? undefined : `${inches}${NNBSP}in`}
                                    />{" "}
                                    tall,{" "}
                                  </span>
                                )}
                              </Show>
                            </span>
                            {/* Only the reviewed, bundled SVG files above supply markup. */}
                            <span class="up" innerHTML={drawing.svg} />
                            <span class="dn">
                              <svg class="hanger" width="12" height={drop + 7} aria-hidden="true">
                                <path d={`M6 0v${drop}`} stroke="currentColor" stroke-width="2" />
                                <circle cx="6" cy={drop + 5} r="4" fill="none" stroke="currentColor" stroke-width="2" />
                              </svg>
                              <span class="tag">
                                <Weight g={build.weightGrams} imperial={formatPounds(build.imperialWeight)} />
                              </span>
                            </span>
                          </a>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </section>
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}

const FABRICS = [
  {
    label: "Woven and coated",
    links: [
      ["Nylon", "nylon"],
      ["Polyester", "polyester"],
      ["Canvas", "canvas"],
    ],
  },
  {
    label: "Laminated",
    links: [
      ["X-Pac", "x-pac"],
      ["ECOPAK", "ecopak"],
      ["ULTRA", "ultra"],
    ],
  },
  { label: "Unwoven composite", links: [["DCF", "dcf"]] },
  { label: "Fused, single polymer", links: [["Graflyte", "graflyte"]] },
] as const;

function FabricDiagram(props: { index: number }) {
  return (
    <svg viewBox="0 0 120 46" aria-hidden="true">
      {props.index === 0 ? (
        <>
          <defs>
            <path
              id="weave"
              d="M0 10q5-9 10 0t10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0M0 10q5 9 10 0t10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0"
            />
          </defs>
          <use href="#weave" y="8" />
          <path stroke-width="4" d="M0 34h120" />
        </>
      ) : props.index === 1 ? (
        <>
          <use href="#weave" y="2" />
          <path d="M0 24l10 6 10-6 10 6 10-6 10 6 10-6 10 6 10-6 10 6 10-6 10 6 10-6" />
          <path stroke-width="3" d="M0 40h120" />
        </>
      ) : props.index === 2 ? (
        <>
          <path stroke-width="3" d="M0 8h120M0 38h120" />
          <path d="M0 18h120" />
          <path stroke-width="5" stroke-linecap="round" stroke-dasharray="0 10" d="M5 28h114" />
        </>
      ) : (
        <>
          <use href="#weave" y="10" />
          <path stroke-width="3" d="M0 28h120" />
        </>
      )}
    </svg>
  );
}

/** A list page the home page links by its size: `total` is the count that page shows beside its filters. */
export interface HomeCount {
  name: string;
  path: string;
  total: number;
}

export function HomePage(props: {
  models: readonly PublicModel[];
  backpacks: boolean;
  counts?: readonly HomeCount[] | undefined;
  latest?: Post | undefined;
}) {
  return (
    <>
      <header class="hero">
        <div>
          <h1>A carry nerd’s journal</h1>
          <p class="thin">{LANDING_DESCRIPTION}</p>
          <Show when={props.counts?.length}>
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the native list role with list-style: none. */}
            <ul class={props.counts?.length === 4 ? "counts four" : "counts"} role="list">
              <For each={props.counts}>
                {(count) => (
                  <li>
                    {/* The space keeps the link's name "36 Backpacks" where the two parts stack. */}
                    <a href={count.path}>
                      <b>{count.total}</b> <span>{count.name}</span>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
        <p class="me">
          Hi, <a href={ABOUT_PATH}>I’m Anish</a>, and this is part journal, part reference: notes on the bags and kit I
          use, and a growing record of the ones I find interesting, whether or not I own them.
          <Show when={props.latest}>
            {(post) => (
              <span>
                Latest from the journal: <a href={post().path}>{curlyQuotes(post().title)}</a>,{" "}
                <time datetime={post().date}>{formatDate(post().date)}</time>
              </span>
            )}
          </Show>
        </p>
        <p class="go">
          <Show when={props.backpacks}>
            <a class="primary" href={BACKPACKS_PATH}>
              Backpacks, lightest first
            </a>
          </Show>
          <a href={FABRICS_PATH}>Fabric guide</a>
        </p>
      </header>
      <Lineup models={props.models} />
      <section class="band">
        <h2>What bags are made of</h2>
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the native list role with list-style: none. */}
        <ul role="list">
          <For each={FABRICS}>
            {(group, index) => (
              <li>
                <FabricDiagram index={index()} />
                <div>
                  <h3>{group.label}</h3>
                  <p>
                    <For each={group.links}>{([label, slug]) => <a href={fabricPath(slug)}>{label}</a>}</For>
                  </p>
                </div>
              </li>
            )}
          </For>
        </ul>
        <p>
          <a href={COMPARE_FABRICS_PATH}>Compare fabrics</a>
          <a href={GLOSSARY_PATH}>Glossary</a>
        </p>
      </section>
    </>
  );
}

/** A fabric note's page, as the Learn page links it. */
export interface FabricNoteLink {
  title: string;
  path: string;
}

export function LearnPage(props: { fabrics: readonly FabricNoteLink[] }) {
  return (
    <section class="hero learn">
      <h1>Learn</h1>
      <ul>
        <li>
          <a href={FABRICS_PATH}>Fabric notes</a>
          <ul>
            <For each={props.fabrics}>
              {(fabric) => (
                <li>
                  <a href={fabric.path}>{fabric.title}</a>
                </li>
              )}
            </For>
          </ul>
        </li>
        <li>
          <a href={COMPARE_FABRICS_PATH}>Compare fabrics</a>
        </li>
        <li>
          <a href={GLOSSARY_PATH}>Glossary</a>
        </li>
      </ul>
    </section>
  );
}
