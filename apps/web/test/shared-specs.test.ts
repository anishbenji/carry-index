import { expect, it } from "vitest";
import { shareBagSpecs } from "../build/shared-specs.ts";

it("shares a value while keeping each version's sources, optional rows and comparison order", () => {
  const row = (label: string, value: string) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const versions = ["a", "b", "c"].map((name, i) => {
    const weight = row("Weight", `500 g <span class="sub">per <a href="https://example.org/${name}">Maker</a></span>`);
    const extra = i === 1 ? row("Laptop", "15″") : "";
    const lines = (i === 1 ? ["B", "A"] : ["A", "B"]).map((text) => `<p class="gl-o">${text}</p>`).join("");
    return `<div class="bp" data-bp="${i + 1}"><div class="card-specs"><dl class="specs">${weight}${extra}${row("Fabric", i === 1 ? "Nylon" : "Canvas")}</dl></div><div class="ataglance"><h4>At a glance</h4>${lines}</div></div>`;
  });
  const body = versions.join("");
  const shared = shareBagSpecs(body, 3);
  expect(shared.match(/500 g/g)).toHaveLength(1);
  expect(shared.match(/Canvas/g)).toHaveLength(1);
  for (const [i, version] of versions.entries()) {
    const root = document.createElement("div");
    root.innerHTML = shared;
    for (const part of root.querySelectorAll("[data-bp]")) {
      if (
        part
          .getAttribute("data-bp")
          ?.split(" ")
          .includes(String(i + 1))
      )
        part.removeAttribute("data-bp");
      else part.remove();
    }
    expect(root.innerHTML).toBe(version.replace(` data-bp="${i + 1}"`, ""));
  }
  const changed = body.replace("<dl", "<aside>Note</aside><dl");
  expect(shareBagSpecs(changed, 3)).toBe(changed);
});
