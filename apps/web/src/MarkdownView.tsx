import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import type { Block, Figure, Inline } from "./markdown.ts";
import { inlineText } from "./markdown.ts";

/**
 * Renders the tree `parseMarkdown` makes. Every value goes through Solid's escaping (text and attributes), and
 * `parseMarkdown` has already refused any link that is not `https:` or relative on the same origin. A table sits in a
 * focusable, labelled region so a keyboard can scroll it on a narrow screen; its label is the heading above it. A
 * block quote is a note (the mock's boxed asides), not a quotation. A figure is an `<img>` of a file the site serves
 * (never inlined: the page budget), sized so it shifts nothing as it loads, with its caption; a row of figures sits in
 * one `.figs` box.
 */
export function Markdown(props: { blocks: readonly Block[] }) {
  let heading = "";
  let tables = 0;
  const labelled = props.blocks.map((block) => {
    if (block.kind === "heading") heading = inlineText(block.content);
    return { block, label: block.kind === "table" ? `${heading} table ${++tables}` : "" };
  });
  return <For each={labelled}>{(item) => <MarkdownBlock block={item.block} label={item.label} />}</For>;
}

function MarkdownBlock(props: { block: Block; label: string }): JSX.Element {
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
        // Focusable so a keyboard can scroll the table when a narrow screen makes it wider than the page.
        <section class="table-wrap" aria-label={props.label} tabindex="0">
          <table>
            <thead>
              <tr>
                <For each={block.head}>
                  {(cell, index) => (
                    <th scope="col" class={block.align[index()] === "right" ? "num" : undefined}>
                      <InlineContent content={cell} />
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={block.rows}>
                {(row) => (
                  <tr>
                    <For each={row}>
                      {(cell, index) => (
                        <td class={block.align[index()] === "right" ? "num" : undefined}>
                          <InlineContent content={cell} />
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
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
 * copy-voice check, only when `cite` is passed down or the link itself was marked as a quoted title when the source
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
