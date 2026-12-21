import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import type { Block, Figure, Inline, TableGroup } from "./markdown.ts";
import { inlineText } from "./markdown.ts";

/**
 * Renders the tree `parseMarkdown` makes. Every value goes through Solid's escaping (text and attributes), and
 * `parseMarkdown` has already refused any link that is not `https:` or relative on the same origin (the shared
 * stylesheet marks an outbound one, as on every page). A table's caption is the heading above it (hidden: the heading shows it), so
 * every table needs a heading of its own. The table sits in a focusable region named by that caption, so a keyboard
 * can scroll it on a narrow screen (the controls script takes it out of the tab order while it does not scroll). Its
 * first column holds row headers, and each group row heads its own `<tbody>`. A block quote is a note (the mock's
 * boxed asides), not a quotation. A table column marked `{quoted}` holds another publisher's words as written, so its
 * body cells carry `data-quoted`, which `copy-check`'s AI idiom and claim-tag groups skip (process voice still
 * reads them). A figure is an `<img>` of a file the site serves (never inlined: the page budget),
 * sized so it shifts nothing as it loads, with its caption; a row of figures sits in one `.figs` box. Each section,
 * a level-2 heading and the blocks up to the next one, sits in its own `<section class="part">`, which the notes'
 * stylesheet lays out only as it nears the viewport; blocks before the first such heading stay loose.
 */
export function Markdown(props: { blocks: readonly Block[] }) {
  let heading: string | undefined;
  let tables = 0;
  const labelled = props.blocks.map((block) => {
    if (block.kind === "heading") heading = inlineText(block.content);
    if (block.kind !== "table") return { block, caption: "", id: "" };
    if (heading === undefined) throw new Error("markdown: a table needs a heading of its own above it, to name it");
    const caption = heading;
    heading = undefined;
    // Underscores are forbidden in authored heading IDs (`markdown.ts` `ID`), so caption IDs never collide with anchors.
    return { block, caption, id: `tcap_${++tables}` };
  });
  const parts: { part: boolean; items: typeof labelled }[] = [];
  for (const item of labelled) {
    const opens = item.block.kind === "heading" && item.block.level === 2;
    const last = parts.at(-1);
    if (opens || last === undefined) parts.push({ part: opens, items: [item] });
    else last.items.push(item);
  }
  const blocks = (items: typeof labelled) => (
    <For each={items}>{(item) => <MarkdownBlock block={item.block} caption={item.caption} id={item.id} />}</For>
  );
  return (
    <For each={parts}>
      {(group) => (group.part ? <section class="part">{blocks(group.items)}</section> : blocks(group.items))}
    </For>
  );
}

/** A table's rows split at its group rows: the rows before the first group (if any), then each group's. */
function sections(rows: readonly Inline[][][], groups: readonly TableGroup[] = []) {
  const starts = [0, ...groups.map((group) => group.before)];
  return starts
    .map((start, i) => ({
      group: i === 0 ? undefined : groups[i - 1],
      rows: rows.slice(start, starts[i + 1] ?? rows.length),
    }))
    .filter((section) => section.group !== undefined || section.rows.length > 0);
}

/** Characters past which a table cell reads as prose: its column keeps a readable width on a phone (notes.css). */
const LONG_CELL = 75;

function MarkdownBlock(props: { block: Block; caption: string; id: string }): JSX.Element {
  const block = props.block;
  switch (block.kind) {
    case "paragraph":
      return (
        <p>
          <InlineContent content={block.content} />
        </p>
      );
    case "quote":
      return (
        <div class="note">
          <InlineContent content={block.content} />
        </div>
      );
    case "list": {
      const items = (
        <For each={block.items}>
          {(item) => (
            <li>
              <InlineContent content={item} />
            </li>
          )}
        </For>
      );
      return block.ordered ? <ol start={block.start === 1 ? undefined : block.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case "table":
      return (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll wide tables even without JavaScript.
        <section class="table-wrap" tabindex="0" aria-labelledby={props.id}>
          <table>
            <caption id={props.id} class="sr-only">
              {props.caption}
            </caption>
            <thead>
              <tr>
                <For each={block.head}>
                  {(cell, index) => (
                    <th
                      scope="col"
                      class={
                        block.align[index()] === "right"
                          ? "num"
                          : block.rows.some((row) => inlineText(row[index()] ?? []).length > LONG_CELL)
                            ? "long"
                            : undefined
                      }
                    >
                      <InlineContent content={cell} />
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <For each={sections(block.rows, block.groups)}>
              {(section) => (
                <tbody>
                  {section.group && (
                    <tr>
                      <th scope="rowgroup" colspan={block.head.length}>
                        <InlineContent content={section.group.content} />
                      </th>
                    </tr>
                  )}
                  <For each={section.rows}>
                    {(row) => (
                      <tr>
                        <For each={row}>
                          {(cell, index) => {
                            const num = block.align[index()] === "right" ? "num" : undefined;
                            const quoted = block.quoted?.[index()] === true ? "" : undefined;
                            const content = <InlineContent content={cell} />;
                            return index() === 0 ? (
                              <th scope="row" class={num} data-quoted={quoted}>
                                {content}
                              </th>
                            ) : (
                              <td class={num} data-quoted={quoted}>
                                {content}
                              </td>
                            );
                          }}
                        </For>
                      </tr>
                    )}
                  </For>
                </tbody>
              )}
            </For>
          </table>
        </section>
      );
    case "figures": {
      const figures = <For each={block.items}>{(figure) => <FigureView figure={figure} />}</For>;
      return block.items.length > 1 ? <div class="figs">{figures}</div> : figures;
    }
    case "heading": {
      const content = <InlineContent content={block.content} />;
      switch (block.level) {
        case 1:
          return <h1 id={block.id}>{content}</h1>;
        case 2:
          return <h2 id={block.id}>{content}</h2>;
        case 3:
          return <h3 id={block.id}>{content}</h3>;
        case 4:
          return <h4 id={block.id}>{content}</h4>;
        case 5:
          return <h5 id={block.id}>{content}</h5>;
        default:
          return <h6 id={block.id}>{content}</h6>;
      }
    }
  }
}

function FigureView(props: { figure: Figure }): JSX.Element {
  const figure = props.figure;
  const image = figure.image;
  if (!image) throw new Error(`figure ${figure.name} (line ${figure.line}) was not resolved to a file by the build`);
  return (
    <figure>
      <img
        src={image.src}
        alt={figure.alt}
        width={image.width}
        height={image.height}
        loading={image.eager ? undefined : "lazy"}
        decoding="async"
      />
      <figcaption>
        {figure.caption}
        {figure.note === undefined ? undefined : (
          <>
            {" "}
            <span>{figure.note}</span>
          </>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * Inline content. An outbound link carries `data-cite`, the mark that exempts a quoted citation title from the
 * copy-check, only when `cite` is passed down or the link itself was marked as a quoted title when the source
 * list was parsed (`inline.cite`); every other link's text is read.
 */
export function InlineContent(props: { content: readonly Inline[]; cite?: boolean }) {
  return <For each={props.content}>{(inline) => <InlineNode inline={inline} cite={props.cite === true} />}</For>;
}

function InlineNode(props: { inline: Inline; cite: boolean }): JSX.Element {
  const inline = props.inline;
  switch (inline.kind) {
    case "text":
      return <>{inline.text}</>;
    case "code":
      return <code>{inline.text}</code>;
    case "em":
      return (
        <em>
          <InlineContent content={inline.content} cite={props.cite} />
        </em>
      );
    case "strong":
      return (
        <strong>
          <InlineContent content={inline.content} cite={props.cite} />
        </strong>
      );
    case "link":
      return (
        <a
          href={inline.href}
          data-cite={(props.cite || inline.cite === true) && inline.href.startsWith("https://") ? "" : undefined}
        >
          <InlineContent content={inline.content} />
        </a>
      );
    case "refs":
      return (
        <sup>
          <For each={inline.numbers}>
            {(n, index) => (
              <>
                {index() > 0 ? "," : ""}
                <a href={`${inline.base ?? ""}#src-${n}`} aria-label={`source ${n}`}>
                  {n}
                </a>
              </>
            )}
          </For>
        </sup>
      );
  }
}
