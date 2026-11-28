import { For } from "solid-js";
import { ABOUT_PATH, COMPARE_FABRICS_PATH, FABRICS_PATH, GLOSSARY_PATH, SOURCES_PATH } from "./content-routes.ts";
import { InlineContent, Markdown } from "./MarkdownView.tsx";
import type { Block, Inline } from "./markdown.ts";
import { bagPath, LISTING_PATH } from "./routes.ts";

/**
 * The fabric notes, glossary, about and sources pages. Note text comes from the tracked Markdown in
 * `content/materials/` (never its `factcheck/` or `research/` folders); the about and sources pages show only
 * the public catalogue export's models and makers. Static, no script.
 */

/** One Markdown note as a page shows it: `build/notes.ts` makes these. */
export interface Note {
  /** The note's public path. */
  path: string;
  /** Its `#` heading with the "Research notes: " prefix removed: the link text and page title. */
  title: string;
  blocks: Block[];
  /** How many numbered sources its "Sources" list holds. */
  sources: number;
}

export interface Maker {
  brand: string;
  models: { name: string; slug: string }[];
}

export type ContentPage =
  | { kind: "fabrics"; hub: Note; notes: Note[] }
  | { kind: "note"; note: Note }
  | { kind: "about"; models: number; makers: number }
  | { kind: "sources"; makers: Maker[]; notes: Note[]; thanks: Inline[] };

const NAV: readonly { path: string; label: string }[] = [
  { path: LISTING_PATH, label: "UHMWPE backpacks" },
  { path: FABRICS_PATH, label: "Fabric notes" },
  { path: COMPARE_FABRICS_PATH, label: "Compare fabrics" },
  { path: GLOSSARY_PATH, label: "Glossary" },
  { path: ABOUT_PATH, label: "About" },
  { path: SOURCES_PATH, label: "Sources" },
];

/**
 * A plain section nav for these pages until the shared site nav lands (slice A); it marks the current page, or
 * "Fabric notes" on a fabric's own note.
 */
function PageNav(props: { current: string }) {
  const current =
    props.current.startsWith(`${FABRICS_PATH}/`) && props.current !== COMPARE_FABRICS_PATH
      ? FABRICS_PATH
      : props.current;
  return (
    <nav class="page-nav" aria-label="Pages">
      <For each={NAV}>
        {(item) => (
          <a
            href={item.path}
            aria-current={item.path === props.current ? "page" : item.path === current ? "true" : undefined}
          >
            {item.label}
          </a>
        )}
      </For>
    </nav>
  );
}

function NoteLinks(props: { notes: readonly Note[] }) {
  return (
    <ul class="note-links">
      <For each={props.notes}>
        {(note) => (
          <li>
            <a href={note.path}>{note.title}</a>
            <span class="sources-count"> {note.sources} sources</span>
          </li>
        )}
      </For>
    </ul>
  );
}

export function ContentPageView(props: { page: ContentPage }) {
  const page = props.page;
  switch (page.kind) {
    case "fabrics":
      return (
        <div class="notes">
          <PageNav current={FABRICS_PATH} />
          <h1>Fabric notes</h1>
          <p class="lede">Research notes on the fabrics the catalogue's bags are made from, each with its sources.</p>
          <h2>The notes</h2>
          <NoteLinks notes={page.notes} />
          <Markdown blocks={page.hub.blocks} shift={1} />
        </div>
      );
    case "note":
      return (
        <div class="notes">
          <PageNav current={page.note.path} />
          <Markdown blocks={page.note.blocks} />
          <p class="back">
            <a href={FABRICS_PATH}>All fabric notes</a>
          </p>
        </div>
      );
    case "about":
      return (
        <div class="notes">
          <PageNav current={ABOUT_PATH} />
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
        </div>
      );
    case "sources":
      return (
        <div class="notes">
          <PageNav current={SOURCES_PATH} />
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
          <p>Each note lists its sources, numbered as the note cites them.</p>
          <NoteLinks notes={page.notes} />
          <h2>Thanks</h2>
          <p>
            <InlineContent content={page.thanks} />
          </p>
        </div>
      );
  }
}
