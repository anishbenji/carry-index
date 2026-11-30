import { For, Show } from "solid-js";
import { FABRICS_PATH, HUB_SOURCES_ID, SOURCES_PATH } from "./content-routes.ts";
import { isoFromDate } from "./listing-view.ts";
import { InlineContent, Markdown } from "./MarkdownView.tsx";
import type { Block, Inline } from "./markdown.ts";
import { bagPath, LISTING_PATH } from "./routes.ts";
import { SkipTarget } from "./SkipTarget.tsx";

/**
 * The fabric notes (an article per sheet, ported from the mock's `materials/v1` pages into
 * `content/materials/articles/`), the glossary, and the about and sources pages. Each article's numbered sources and
 * series credit come from its research note in `content/materials/`, so the two never drift apart. The about and
 * sources pages show only the public catalogue export's models and makers. Static, no script.
 */

/** One page of the fabric notes, in the mock's sheet order. */
export interface Sheet {
  id: string;
  path: string;
  /** Its label in the fabric notes nav. */
  label: string;
}

export interface Article {
  sheet: Sheet;
  title: string;
  subtitle: string;
  lede: Inline[];
  /** The at-a-glance facts under the lede. */
  glance: { term: string; value: Inline[] }[];
  /** The `##` sections, for the contents nav. */
  toc: { id: string; text: string }[];
  /** Everything from the first `##` on. */
  blocks: Block[];
  /** The numbered sources, from the sheet's research note: item N is `#src-N` on `sourcesPath`. */
  sources: Inline[][];
  /** The page the numbered sources are listed on: this sheet's own, or the sources page for the hub (N2). */
  sourcesPath: string;
  /** The research note's credit for the series that guided the topics. */
  credit: Inline[];
  /** The day the research note was written. */
  updated: string;
  prev?: Sheet | undefined;
  next?: Sheet | undefined;
}

export interface Maker {
  brand: string;
  models: { name: string; slug: string }[];
}

export type ContentPage =
  | { kind: "article"; article: Article; sheets: Sheet[] }
  | { kind: "about"; models: number; makers: number }
  | {
      kind: "sources";
      makers: Maker[];
      /** The hub's sources, listed here because they do not fit the hub's page budget. */
      hubTitle: string;
      hubSources: Inline[][];
      notes: { title: string; path: string; sources: number }[];
      thanks: Inline[];
    };

function SourceList(props: { sources: readonly Inline[][] }) {
  return (
    <ol class="srclist">
      <For each={props.sources}>
        {(source, index) => (
          <li id={`src-${index() + 1}`}>
            <InlineContent content={source} />
          </li>
        )}
      </For>
    </ol>
  );
}

function ArticleView(props: { article: Article; sheets: Sheet[] }) {
  const article = props.article;
  const ownSources = article.sourcesPath === article.sheet.path;
  return (
    <div class="notes article">
      <nav class="sheet-nav" aria-label="Fabric notes">
        <For each={props.sheets}>
          {(sheet) => (
            <a href={sheet.path} aria-current={sheet.path === article.sheet.path ? "page" : undefined}>
              {sheet.label}
            </a>
          )}
        </For>
      </nav>
      <SkipTarget />
      <header class="hero">
        <p class="kicker">
          Fabric notes · Updated <time datetime={isoFromDate(article.updated)}>{article.updated}</time>
        </p>
        <h1>
          {article.title}
          <span class="thin">{article.subtitle}</span>
        </h1>
        <p class="lede">
          <InlineContent content={article.lede} />
        </p>
        <Show when={article.glance.length > 0}>
          <dl class="glance">
            <For each={article.glance}>
              {(item) => (
                <div>
                  <dt>{item.term}</dt>
                  <dd>
                    <InlineContent content={item.value} />
                  </dd>
                </div>
              )}
            </For>
          </dl>
        </Show>
        <nav class="toc" aria-label="On this page">
          <For each={article.toc}>{(entry) => <a href={`#${entry.id}`}>{entry.text}</a>}</For>
          <a href={ownSources ? "#sources" : `${article.sourcesPath}#${HUB_SOURCES_ID}`}>Sources</a>
        </nav>
      </header>
      <Markdown blocks={article.blocks} />
      <h2 id="sources">Where the numbers come from</h2>
      <Show
        when={ownSources}
        fallback={
          <p>
            Every figure on this page links to one of its {article.sources.length} sources, listed on the{" "}
            <a href={`${article.sourcesPath}#${HUB_SOURCES_ID}`}>sources page</a>. I opened each one on{" "}
            {article.updated}.
          </p>
        }
      >
        <p>
          Every figure on this page links to one of these. I opened each one on {article.updated}. Dates are the page's
          own where it shows one.
        </p>
        <SourceList sources={article.sources} />
      </Show>
      <p class="credit">
        <InlineContent content={article.credit} />
      </p>
      <nav class="pager" aria-label="Previous and next">
        <Show when={article.prev}>
          {(prev) => (
            <a href={prev().path} class="prev">
              <span>Previous</span>
              {prev().label}
            </a>
          )}
        </Show>
        <Show when={article.next}>
          {(next) => (
            <a href={next().path} class="next">
              <span>Next</span>
              {next().label}
            </a>
          )}
        </Show>
      </nav>
    </div>
  );
}

export function ContentPageView(props: { page: ContentPage }) {
  const page = props.page;
  switch (page.kind) {
    case "article":
      return <ArticleView article={page.article} sheets={page.sheets} />;
    case "about":
      return (
        <div class="notes">
          <h1>About Carry Journal</h1>
          <p class="lede">
            Carry Journal is a catalogue of backpacks: {page.models} bags from {page.makers} makers, with each build's
            weight, capacity and main fabric.
          </p>
          <p>
            The <a href={LISTING_PATH}>backpack listing</a> shows every build; the{" "}
            <a href={FABRICS_PATH}>fabric notes</a> explain the materials, and <a href={SOURCES_PATH}>sources</a> lists
            the makers and the references behind the notes.
          </p>
          <h2>What’s here</h2>
          <p>
            Carry Journal is my running list of EDC and travel backpacks made in UHMWPE fabrics, with notes on the
            fabrics themselves.
          </p>
          <p>
            A pack is listed when its shell is a UHMWPE fabric: UHMWPE carries the load and the maker sells the fabric
            as UHMWPE. A nylon ripstop with a UHMWPE grid doesn't count.
          </p>
          <p>
            Each pack has its own page with its versions, weight, volume, price and line drawings. The fabric notes
            cover ULTRA, Graflyte, UHMWPE itself, DCF, X-Pac, ECOPAK, nylon and polyester, with a side-by-side
            comparison and a glossary.
          </p>
          <h2>How it’s checked</h2>
          <p>
            Specs and prices come from each maker's own page, and every card says when they were checked. Pros and cons
            come from reviews and owner reports, each linked to where it was said. Anything not checked is marked
            unverified. Every source is on the <a href={SOURCES_PATH}>Sources page</a>.
          </p>
          <h2>Independence</h2>
          <p>
            There are no affiliate links, ads or sponsored posts. Nobody pays to be listed, and makers don't see a page
            before it goes up.
          </p>
          <h2>Privacy</h2>
          <p>
            The site sets no cookies and loads nothing from other sites. Your theme and units choice stays in your own
            browser.
          </p>
          {/* The owner's Contact section (the public alias, ADR-0033) goes here once the email scans allow it. */}
          <h2>Licences</h2>
          <p>
            The site's code is MIT-licensed. The catalogue data is CC BY 4.0; the airline size data is not licensed for
            reuse. The drawings and the writing are mine, all rights reserved. Quoted reviews belong to their authors.
          </p>
        </div>
      );
    case "sources":
      return (
        <div class="notes">
          <h1>Sources and thanks</h1>
          <h2>Makers</h2>
          <ul class="makers">
            <For each={page.makers}>
              {(maker) => (
                <li>
                  {maker.brand}:{" "}
                  <For each={maker.models}>
                    {(model, index) => (
                      <>
                        {index() > 0 ? ", " : ""}
                        <a href={bagPath(model.slug)}>{model.name}</a>
                      </>
                    )}
                  </For>
                </li>
              )}
            </For>
          </ul>
          <h2>Fabric notes</h2>
          <p>Each page lists its sources at the end, numbered as the page cites them.</p>
          <ul class="note-links">
            <For each={page.notes}>
              {(note) => (
                <li>
                  <a href={note.path === FABRICS_PATH ? `#${HUB_SOURCES_ID}` : `${note.path}#sources`}>{note.title}</a>
                  <span class="sources-count"> {note.sources} sources</span>
                </li>
              )}
            </For>
          </ul>
          <h2 id={HUB_SOURCES_ID}>Sources for {page.hubTitle}</h2>
          <p>Numbered as that page cites them. I opened each one on the date the page gives.</p>
          <SourceList sources={page.hubSources} />
          <h2>Thanks</h2>
          <p>
            <InlineContent content={page.thanks} />
          </p>
        </div>
      );
  }
}
