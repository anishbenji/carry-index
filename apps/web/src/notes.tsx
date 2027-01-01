import { For, Show } from "solid-js";
import { articleAnchors, fabricListOf, sourceAnchors } from "./anchors.ts";
import { FABRICS_PATH, HUB_SOURCES_ID, MAKERS_PATH, SOURCES_PATH } from "./content-routes.ts";
import { formatDate, isoFromDate } from "./listing-view.ts";
import { InlineContent, Markdown } from "./MarkdownView.tsx";
import type { Block, Inline } from "./markdown.ts";
import { curlyQuotes } from "./markdown.ts";
import { PageLinks } from "./PageLinks.tsx";
import { BACKPACKS_PATH, BAGS_PATH, bagPath, listPath } from "./routes.ts";
import { SkipTarget } from "./SkipTarget.tsx";

/**
 * The site's public contact alias (ADR-0033), the one email address the address scans allow (CI's and
 * `PUBLIC_CONTACT_ALIAS` in `packages/deploy/src/canary.ts`), written standalone with plain ASCII punctuation beside it.
 */
export const CONTACT_ALIAS = "hello@carryjournal.com";

/**
 * The fabric notes (an article per sheet, ported from the mock's `materials/v1` pages into
 * `content/materials/articles/`), the glossary, and the about and sources pages. Each article's numbered sources and
 * series credit come from its research note in `content/materials/`, so the two never drift apart. The about page
 * describes the site without reading the catalogue; the sources page shows only the public catalogue export's models
 * and makers. Static, no script.
 */

/** One page of the fabric notes, in the mock's sheet order. */
export interface Sheet {
  id: string;
  path: string;
  /** Its label in the fabric notes nav. */
  label: string;
  /** The article this page belongs to; a page with one is not in the fabric notes nav. */
  parent?: string;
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
  /** The `#src-` id of each source, where it is not the source's number. */
  sourceIds?: number[];
  /** The page the numbered sources are listed on: this sheet's own, or the sources page for the hub (N2). */
  sourcesPath: string;
  /** The research note's credit for the series that guided the topics. */
  credit?: Inline[] | undefined;
  /** The day the research note was written; a list made from the catalogue has none. */
  updated?: string;
  prev?: Sheet | undefined;
  next?: Sheet | undefined;
  /** The fabric the page's bags are in, by its name inside a sentence. */
  fabric?: { id: string; name: string };
  /** The live bags in it, by maker (D115). A page of its own for them has them in `blocks`. */
  bags?: Block[];
  /** Set on each page of a makers' page that has several. */
  numbered?: NumberedPage;
}

export interface NumberedPage {
  /** The address of the first page. */
  base: string;
  number: number;
  count: number;
  /** On the first page, each maker on a later one, under the `#` name it would have here; on a later page, the others by what they list. */
  others: { id?: string; text: string; href: string }[];
}

export interface Maker {
  brand: string;
  models: { name: string; slug: string }[];
}

/** A journal post (`content/journal/<slug>.md`). */
export interface Post {
  path: string;
  file: string;
  title: string;
  /** `YYYY-MM-DD`, as the file gives it. */
  date: string;
  description: string;
  blocks: Block[];
}

export type ContentPage =
  | { kind: "journal"; posts: readonly Post[] }
  | { kind: "post"; post: Post }
  | { kind: "article"; article: Article; sheets: Sheet[] }
  | { kind: "about" }
  | {
      kind: "sources";
      /** The hub's sources, listed here because they do not fit the hub's page budget. */
      hubTitle: string;
      hubSources: Inline[][];
      notes: { title: string; path: string; sources: number }[];
      thanks: Inline[];
    }
  | { kind: "makers"; makers: Maker[] };

function SourceList(props: { sources: readonly Inline[][]; anchors: readonly string[] }) {
  return (
    <ol class="srclist">
      <For each={props.sources}>
        {(source, index) => (
          <li id={props.anchors[index()]}>
            <InlineContent content={source} />
          </li>
        )}
      </For>
    </ol>
  );
}

/** Each maker with its models, linked to their bag pages. */
function MakerList(props: { makers: readonly Maker[] }) {
  return (
    <ul class="makers">
      <For each={props.makers}>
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
  );
}

function ArticleView(props: { article: Article; sheets: Sheet[] }) {
  const article = props.article;
  const ownSources = article.sourcesPath === article.sheet.path;
  const anchors = articleAnchors(article);
  const page = fabricListOf(article);
  const fabric = page ?? article.fabric;
  return (
    <div class="notes article">
      <nav class="sheet-nav" aria-label="Fabric notes">
        <For each={props.sheets}>
          {(sheet) => (
            <a
              href={sheet.path}
              aria-current={
                sheet.path === article.sheet.path ? "page" : sheet.path === article.sheet.parent ? "true" : undefined
              }
            >
              {sheet.label}
            </a>
          )}
        </For>
      </nav>
      <SkipTarget />
      <header class="hero">
        <p class="kicker">
          Fabric notes
          <Show when={article.updated}>
            {(updated) => (
              <>
                {" "}
                · Updated <time datetime={isoFromDate(updated())}>{updated()}</time>
              </>
            )}
          </Show>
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
                <>
                  <dt>{item.term}</dt>
                  <dd>
                    <InlineContent content={item.value} />
                  </dd>
                </>
              )}
            </For>
          </dl>
        </Show>
        <nav class="toc" aria-label="On this page">
          <For each={article.toc}>{(entry) => <a href={`#${entry.id}`}>{entry.text}</a>}</For>
          {fabric && <a href={`#${anchors.bags}`}>Bags in {fabric.name}</a>}
          {article.sources.length > 0 && (
            <a href={ownSources ? `#${anchors.sources}` : `${article.sourcesPath}#${HUB_SOURCES_ID}`}>Sources</a>
          )}
        </nav>
        <Show when={article.numbered?.others.length ? article.numbered : undefined}>
          {(numbered) => (
            <nav class="toc" aria-label={numbered().number > 1 ? "On other pages" : "On later pages"}>
              <For each={numbered().others}>
                {(entry) => (
                  <a id={entry.id} href={entry.href}>
                    {entry.text}
                  </a>
                )}
              </For>
            </nav>
          )}
        </Show>
      </header>
      <Markdown blocks={article.blocks} />
      {fabric && (
        <section class="part">
          <h2 id={anchors.bags}>Bags in {fabric.name}</h2>
          {(page || !article.bags) && (
            <p>
              See{" "}
              {page && (
                <>
                  <a href={listPath({ fabric: page })}>{page.name} backpacks</a> or{" "}
                </>
              )}
              <a href={`${BAGS_PATH}?fabric=${fabric.id}`}>every bag in {fabric.name}</a>.
            </p>
          )}
          <Show when={article.bags}>{(bags) => <Markdown blocks={bags()} />}</Show>
        </section>
      )}
      <Show when={article.sources.length > 0}>
        <h2 id={anchors.sources}>Where the numbers come from</h2>
        <Show
          when={ownSources}
          fallback={
            <p>
              Every figure on this page links to one of its {article.sources.length} sources, listed on the{" "}
              <a href={`${article.sourcesPath}#${HUB_SOURCES_ID}`}>sources page</a>.
            </p>
          }
        >
          <p>
            {curlyQuotes(
              "Every figure on this page links to one of these. Dates are the page's own where it shows one.",
            )}
          </p>
          <SourceList sources={article.sources} anchors={anchors.sourceList} />
        </Show>
      </Show>
      <Show when={article.credit}>
        {(credit) => (
          <p class="credit">
            <InlineContent content={credit()} />
          </p>
        )}
      </Show>
      <Show when={article.numbered}>
        {(numbered) => <PageLinks label={`${article.sheet.label} pages`} {...numbered()} />}
      </Show>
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

/** The post with schema.org Article data (ADR-0008) on the text it shows, so the page needs no script for it. */
function PostView(props: { post: Post }) {
  const post = props.post;
  return (
    <article class="notes hero" itemscope itemtype="https://schema.org/Article">
      <header>
        <h1 itemprop="headline">{curlyQuotes(post.title)}</h1>
        <p>
          <time datetime={post.date} itemprop="datePublished">
            {formatDate(post.date)}
          </time>
          {" · "}
          <span itemprop="author" itemscope itemtype="https://schema.org/Person">
            <span itemprop="name">Anish Benjamin</span>
          </span>
        </p>
      </header>
      <Markdown blocks={post.blocks} />
    </article>
  );
}

export function ContentPageView(props: { page: ContentPage }) {
  const page = props.page;
  switch (page.kind) {
    case "article":
      return <ArticleView article={page.article} sheets={page.sheets} />;
    case "post":
      return <PostView post={page.post} />;
    case "journal":
      return (
        <section class="hero learn">
          <h1>Journal</h1>
          {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none. */}
          <ul class="posts" role="list">
            <For each={page.posts}>
              {(post) => (
                <li>
                  <a href={post.path}>{curlyQuotes(post.title)}</a>{" "}
                  <time datetime={post.date}>{formatDate(post.date).replaceAll(" ", "\u00a0")}</time>
                </li>
              )}
            </For>
          </ul>
        </section>
      );
    case "about":
      return (
        <div class="notes">
          <h1>About Carry Journal</h1>
          <h2>{curlyQuotes("What's here")}</h2>
          <p>
            {curlyQuotes(
              "Hi, I'm Anish, and I'm a carry nerd. Carry Journal is part journal, part reference: notes on the bags and kit I use every day and when I travel, and a growing record of bags I find interesting, whether or not I own them.",
            )}
          </p>
          <p>
            {curlyQuotes(
              "I compare the details that decide whether a bag works: what it weighs, how much it holds, what it's made of and what its owners say after living with it. If you're choosing a bag, start with ",
            )}
            <a href={`${BACKPACKS_PATH}/compare`}>the comparisons</a>. If you want to know what separates one fabric
            from another, <a href={FABRICS_PATH}>the fabric guide</a> is for you.
          </p>
          <h2>{curlyQuotes("How it's checked")}</h2>
          <p>
            {curlyQuotes(
              "Specs and prices come from each maker's own store unless the card names another source, and each card with a price gives the date it was checked. For and Against points come from reviews and owner reports, each linked on the bag's page to where it was said.",
            )}
          </p>
          <h2>Independence</h2>
          <p>
            {curlyQuotes(
              "No ads or sponsored posts. Nobody pays to be listed, and makers don't see a page before it goes up.",
            )}
          </p>
          <h2>Privacy</h2>
          <p>
            No cookies, no trackers, and nothing loads from other sites. Your theme and units choice is saved in your
            own browser.
          </p>
          <h2>Contact</h2>
          <p>
            To report a mistake or suggest a pack, write to <a href={`mailto:${CONTACT_ALIAS}`}>{CONTACT_ALIAS}</a>.
          </p>
          <h2>Licences</h2>
          <p>
            {curlyQuotes(
              "The site's code is MIT-licensed. The catalogue data is CC BY 4.0; the airline size data is not licensed for reuse. The writing and line drawings are all rights reserved. Quoted reviews and makers' descriptions belong to their authors, and product names and trademarks to their owners.",
            )}
          </p>
        </div>
      );
    case "sources":
      return (
        <div class="notes">
          <h1>Sources and thanks</h1>
          <h2>Makers</h2>
          <p>
            Every bag on the site is listed on the <a href={MAKERS_PATH}>Bags by maker</a> page.
          </p>
          <h2>Fabric notes</h2>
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
          <SourceList sources={page.hubSources} anchors={sourceAnchors({ sources: page.hubSources })} />
          <h2>Thanks</h2>
          <p>
            <InlineContent content={page.thanks} />
          </p>
        </div>
      );
    case "makers":
      return (
        <div class="notes">
          <h1>Bags by maker</h1>
          <p>
            Every maker on Carry Journal, with its bags. See also <a href={SOURCES_PATH}>Sources and thanks</a>.
          </p>
          <MakerList makers={page.makers} />
        </div>
      );
  }
}
