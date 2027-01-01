import { For } from "solid-js";
import { numberedPath } from "./routes.ts";

/** The links between the numbered pages of `base`, with the one shown, `number`, marked. */
export function PageLinks(props: { label: string; base: string; count: number; number: number }) {
  return (
    <nav aria-label={props.label} data-pages>
      <For each={Array.from({ length: props.count }, (_, i) => i + 1)}>
        {(n) => (
          <>
            <a href={numberedPath(props.base, n)} aria-current={n === props.number ? "page" : undefined}>
              Page {n}
            </a>{" "}
          </>
        )}
      </For>
    </nav>
  );
}
