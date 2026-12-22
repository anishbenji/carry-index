/** The pane of a list's card that shows a version: the one that links to it, `#v-<slug>`. Its number is its switch's. */
export const paneOf = (card: Pick<ParentNode, "querySelectorAll"> | null, version: string): string | null | undefined =>
  [...(card?.querySelectorAll(".bp > .more a") ?? [])]
    .find((link) => link.getAttribute("href")?.endsWith(`#v-${version}`))
    ?.closest(".bp")
    ?.getAttribute("data-bp");

/** The switch on a bag's card that shows a version. */
export function switchTo(doc: Document, bag: string, version: string): HTMLLabelElement | null | undefined {
  const card = doc.getElementById(`bag-${bag}`);
  const pane = paneOf(card, version);
  return [...(card?.querySelectorAll<HTMLInputElement>(".bsw input") ?? [])]
    .find((input) => input.value === pane)
    ?.closest("label");
}
