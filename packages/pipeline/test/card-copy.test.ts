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
        "The zipped front mesh pocket has a narrow opening. The pocket is hard to use when the pack is full. In Jun " +
          "2025, an owner called the front pocket nearly unusable when the pack was full.",
      ),
      "the front-pocket line",
    ).toBe(true);
    expect(dragonfly.filter((t) => /\bowners find it close to unusable\b/i.test(t)).length, "a pooled judgement").toBe(
      0,
    );
  });

  it("say what the Travel Pack 4's false bottom does for the laptop (73 voice-sol r6)", () => {
    const tp4 = lines("aer-travel-pack-4-28l");
    expect(
      tp4.includes("A false bottom keeps the laptop above the base to protect it if the bag is dropped."),
      "the false-bottom line",
    ).toBe(true);
    expect(tp4.filter((t) => /\bdrop protection\b/i.test(t)).length, "the bare drop-protection phrase").toBe(0);
  });

  it("say plainly whom the CT21 Lite suits", () => {
    const ct21 = lines("ctactical-ct21-lite");
    expect(ct21.includes("A good fit if you want one main compartment and a simple layout."), "the layout line").toBe(
      true,
    );
    expect(ct21.filter((t) => /\blow[- ]fuss carry\b/i.test(t)).length, "the low-fuss phrase").toBe(0);
  });

  it("say the CT15 Plus pocket layout can feel busy, without predicting that some will find it over-organised (voice-sol r4)", () => {
    const ct15 = lines("ctactical-ct15-plus");
    expect(ct15.includes("The pocket layout can feel busy."), "the pocket-layout line").toBe(true);
    expect(ct15.filter((t) => /\bover-organi[sz]ed\b/i.test(t)).length, "the over-organised prediction").toBe(0);
  });

  it("lead the Cicada's stand-up line with the dated owner review that says it (voice-sol r4)", () => {
    const cicada = lines("ula-cicada-22l");
    expect(
      cicada.includes(
        "As of 17 Nov 2026, an owner review on ULA Equipment's site said the Cicada stood up on its own better than " +
          "any other bag the owner had used.",
      ),
      "the stand-up line",
    ).toBe(true);
    expect(cicada.filter((t) => /^In an owner review\b/.test(t)).length, "the buried attribution").toBe(0);
  });
});
