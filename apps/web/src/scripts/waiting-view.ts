/**
 * What a large list does with a choice made before all its cards are in (`later-cards.ts`): it registers at once, the
 * status line says so, and the list is drawn once, from the latest choice. Until then, and if the cards cannot be
 * had, the list and its address stay as they are.
 */
import type { LaterCards } from "./later-cards.ts";
import { controlButton } from "./later-cards.ts";
import { NUMBERED } from "./numbered-only.ts";

export interface WaitingView {
  /** Takes the choice now in the controls, if it has to wait for cards. */
  waits(): boolean;
  /** Gets the cards the reader has asked for, then draws the choice in the controls. */
  load(): void;
  /** The list has been drawn as chosen. */
  drawn(): void;
  /** The cards are in: takes back a message that they are not. */
  joined(): void;
}

export function waitingView(
  doc: Document,
  later: LaterCards,
  count: HTMLElement,
  home: HTMLElement,
  reload: () => void,
  current: () => () => void,
  commit: () => void,
): WaitingView {
  let shown = current();
  // A later request, or a drawn list, outdates the ones before it.
  let request = 0;
  let failed = false;

  const { bar, button } = controlButton(doc, "Try again");
  button.hidden = true;
  count.after(bar);

  let bagLink: Node | undefined;
  const load = (): void => {
    const wanted = current();
    const id = later.pages?.wanted.id;
    const mine = ++request;
    failed = false;
    const status = later.pages?.wanted.status ?? "Loading…";
    if (count.textContent !== status) count.textContent = status;
    bagLink?.parentNode?.removeChild(bagLink);
    button.hidden = true;
    void later.need().then((came) => {
      if (mine !== request) return;
      if (came) {
        later.still(commit);
        return;
      }
      failed = true;
      shown();
      if (id) {
        const link = doc.createElement("a");
        link.href = `/bags/${id.slice(4)}`;
        link.textContent = "Open this bag";
        bagLink = link;
        count.after(link);
      }
      count.textContent =
        NUMBERED || later.pages ? "Some bags didn’t load." : `${later.waiting} backpacks didn’t load.`;
      button.textContent = later.stale ? "Reload" : "Try again";
      button.hidden = false;
      button.onclick = () => {
        wanted();
        if (later.stale) reload();
        else load();
      };
    });
  };

  return {
    waits() {
      if (!later.waiting) return false;
      load();
      return true;
    },
    load,
    drawn() {
      bagLink?.parentNode?.removeChild(bagLink);
      shown = current();
      request++;
      failed = false;
      if (doc.activeElement === button) home.focus({ preventScroll: true });
      button.hidden = true;
    },
    joined() {
      if (!NUMBERED && failed && !later.pages) commit();
    },
  };
}
