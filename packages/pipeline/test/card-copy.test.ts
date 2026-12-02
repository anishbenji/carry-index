import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readPublicExport } from "../src/public.ts";

// The committed card lines, as the site exports them. Booleans and counts with fixed messages keep card text out of
// the public CI log on failure.
describe("the committed card lines (voice-sol r3)", () => {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const lines = (slug: string): string[] => {
    const model = readPublicExport(repo).models.find((m) => m.slug === slug);
    if (!model) throw new Error("a committed model is missing");
    return [...model.claims.for, ...model.claims.against, ...model.claims.notes].map((c) => c.text);
  };

  it("attribute the Dragonfly's strongest pocket judgement to the one owner who made it", () => {
    const dragonfly = lines("ula-dragonfly-30l");
    expect(
      dragonfly.includes(
        "The zipped front mesh pocket has a narrow opening and is hard to use when the pack is full. In a June 2025 " +
          "review, one owner described it as nearly unusable when full.",
      ),
      "the front-pocket line",
    ).toBe(true);
    expect(dragonfly.filter((t) => /\bowners find it close to unusable\b/i.test(t)).length, "a pooled judgement").toBe(
      0,
    );
  });

  it("say plainly whom the CT21 Lite suits", () => {
    const ct21 = lines("ctactical-ct21-lite");
    expect(ct21.includes("A good fit if you want one main compartment and a simple layout."), "the layout line").toBe(
      true,
    );
    expect(ct21.filter((t) => /\blow[- ]fuss carry\b/i.test(t)).length, "the low-fuss phrase").toBe(0);
  });
});
