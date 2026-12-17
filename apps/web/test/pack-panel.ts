import { initDirectory } from "../src/scripts/directory-dom.ts";
import { CATALOGUE } from "./fixtures.ts";

export function openPanel(doc: Document) {
  initDirectory(doc);
  doc.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
  if (doc.querySelector<HTMLElement>("#facets")?.hidden !== false) throw Error("Missing open filters");
}

export function choices(root: ParentNode, label: string) {
  const group = [...root.querySelectorAll("#facets fieldset")].find(
    (el) => el.querySelector("legend")?.textContent === label,
  );
  if (!group) throw Error(`Missing ${label} group`);
  return [...group.querySelectorAll("button")];
}

// A family card appears only for fabrics used by a listed bag.
export const allFamilies = CATALOGUE.models.map((model) => ({
  ...model,
  builds: model.builds.map((build) => ({
    ...build,
    fabric: "uhmwpe" as const,
    shellFabrics: [
      ...build.shellFabrics,
      { style: "ALUULA Graflyte", family: "ALUULA" },
      { style: "Axodyne", family: "Axodyne" },
    ],
  })),
}));
