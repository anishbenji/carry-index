import { add } from "../scripts/verified-asset.ts";

const MOST = 5;

/** Up to five bags held on the chart, each listed in `list` as a button that lets it go. `changed` hears every change. */
export function comparison(list: HTMLElement, pick: HTMLElement, about: (bag: number) => string, changed: () => void) {
  const picks = new Set<number>();
  /** Holds a bag, or lets it go if it is held. False when five others are. */
  const toggle = (bag: number) => {
    if (!picks.delete(bag)) {
      if (picks.size === MOST) return false;
      picks.add(bag);
    }
    changed();
    return true;
  };
  const write = () => {
    list.replaceChildren();
    for (const bag of picks) {
      const button = add(list, "button", `× ${about(bag)}`);
      button.ariaLabel = `Remove ${about(bag)}`;
      button.onclick = () => {
        toggle(bag);
        // The pressed button is gone, so focus goes to the next one, or back to the picker after the last.
        (list.querySelector("button") ?? pick).focus({ preventScroll: true });
      };
    }
  };
  return { picks, toggle, write };
}
