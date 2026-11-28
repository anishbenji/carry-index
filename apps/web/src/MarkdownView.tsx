import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import type { Block, Inline } from "./markdown.ts";

/**
 * Renders the tree `parseMarkdown` makes. Every value goes through Solid's escaping (text and attributes), and
 * `parseMarkdown` has already refused any link that is not `https:` or relative. `shift` lowers every heading by that
 * many levels, so a note's own `#` heading can sit under a page's `h1`.
 */
export function Markdown(props: { blocks: readonly Block[]; shift?: number }) {
  return <For each={props.blocks}>{(block) => <MarkdownBlock block={block} shift={props.shift ?? 0} />}</For>;
}

function MarkdownBlock(props: { block: Block; shift: number }): JSX.Element {
  const block = props.block;
  if (block.kind === "paragraph") {
    return (
      <p>
        <InlineContent content={block.content} />
      </p>
    );
  }
  if (block.kind === "list") {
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
  const content = <InlineContent content={block.content} />;
  switch (Math.min(6, block.level + props.shift)) {
    case 1:
      return <h1>{content}</h1>;
    case 2:
      return <h2>{content}</h2>;
    case 3:
      return <h3>{content}</h3>;
    case 4:
      return <h4>{content}</h4>;
    case 5:
      return <h5>{content}</h5>;
    default:
      return <h6>{content}</h6>;
  }
}

export function InlineContent(props: { content: readonly Inline[] }) {
  return <For each={props.content}>{(inline) => <InlineNode inline={inline} />}</For>;
}

function InlineNode(props: { inline: Inline }): JSX.Element {
  const inline = props.inline;
  switch (inline.kind) {
    case "text":
      return <>{inline.text}</>;
    case "code":
      return <code>{inline.text}</code>;
    case "em":
      return (
        <em>
          <InlineContent content={inline.content} />
        </em>
      );
    case "strong":
      return (
        <strong>
          <InlineContent content={inline.content} />
        </strong>
      );
    case "link":
      return (
        <a href={inline.href}>
          <InlineContent content={inline.content} />
        </a>
      );
  }
}
