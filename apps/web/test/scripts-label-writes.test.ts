import { describe, expect, it } from "vitest";
import { BOOT_SCRIPT } from "../src/scripts/boot.ts";
import { applyUnits } from "../src/scripts/controls-dom.ts";
import { UNITS_KEY } from "../src/scripts/prefs.ts";
import { formatImperial } from "../src/scripts/units.ts";

const LABELS = [
  '<span id="w" data-unit="g" data-v="520">520 g</span>',
  '<span id="c" data-unit="l" data-v="30">30 L</span>',
  '<span id="h" data-unit="mm" data-v="480">480 mm</span>',
  '<span id="r" data-unit="gpl" data-v="17.3">17.3 g/L</span>',
].join("");

/** Text writes to unit labels: a changed text node, or a label's children replaced (what `textContent =` does). */
function labelTextWrites(run: () => void): number {
  const observer = new MutationObserver(() => {});
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  run();
  const records = observer.takeRecords();
  observer.disconnect();
  return records.filter((r) => {
    const target = r.target.nodeType === Node.TEXT_NODE ? r.target.parentElement : (r.target as Element);
    return target?.closest("[data-unit]") && (r.type === "characterData" || r.removedNodes.length > 0);
  }).length;
}

describe("unit labels are written only when their text changes", () => {
  it("applyUnits writes no label on a metric page and still converts every label to imperial and back", () => {
    delete document.documentElement.dataset.units;
    document.body.innerHTML = LABELS;
    expect(labelTextWrites(() => applyUnits(document, "metric"))).toBe(0);

    expect(labelTextWrites(() => applyUnits(document, "imperial"))).toBe(4);
    expect(document.getElementById("w")?.textContent).toBe(formatImperial("g", 520));
    expect(document.getElementById("c")?.textContent).toBe(formatImperial("l", 30));
    expect(document.getElementById("h")?.textContent).toBe(formatImperial("mm", 480));
    expect(document.getElementById("r")?.textContent).toBe(formatImperial("gpl", 17.3));
    expect(labelTextWrites(() => applyUnits(document, "imperial"))).toBe(0);

    expect(labelTextWrites(() => applyUnits(document, "metric"))).toBe(4);
    expect(document.getElementById("w")?.textContent).toBe("520 g");
    expect(document.getElementById("r")?.textContent).toBe("17.3 g/L");
  });

  it("the boot snippet converts every label once for an imperial visitor and rewrites none on a later pass", () => {
    delete document.documentElement.dataset.units;
    document.body.innerHTML = LABELS;
    localStorage.clear();
    localStorage.setItem(UNITS_KEY, "imperial");
    expect(labelTextWrites(() => new Function(BOOT_SCRIPT)())).toBe(4);
    expect(document.getElementById("h")?.textContent).toBe(formatImperial("mm", 480));
    // The snippet runs again on every frame while parsing and on DOMContentLoaded; then nothing changes.
    expect(labelTextWrites(() => new Function(BOOT_SCRIPT)())).toBe(0);
    expect(labelTextWrites(() => applyUnits(document, "imperial"))).toBe(0);
    localStorage.clear();
    delete document.documentElement.dataset.units;
  });
});
