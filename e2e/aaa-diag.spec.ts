import { test } from "@playwright/test";

// Throwaway diagnosis for #98, never merged: which font the listing is set in on CI, and how far each reserve is off.
for (const width of [320, 390, 1024])
  for (const mode of ["as-is", "forced", "forced+relayout"])
    test(`diag ${width} ${mode}`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/uhmwpe-backpacks", { waitUntil: "load" });
      const cdp = await context.newCDPSession(page);
      await cdp.send("DOM.enable");
      await cdp.send("CSS.enable");
      const fonts = async (sel: string) => {
        const { root } = await cdp.send("DOM.getDocument");
        const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel });
        const used = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
        return used.fonts.map((f) => `${f.familyName}${f.isCustomFont ? "*" : ""}:${f.glyphCount}`).join(",");
      };
      const before = [await fonts("h1"), await fonts("header"), await fonts("#packs .card")];
      const out = await page.evaluate(async (mode) => {
        const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const statusBefore = [...document.fonts].map((f) => `${f.status}/${f.display}`).join(",");
        if (mode !== "as-is") {
          const rule = [...document.styleSheets]
            .flatMap((s) => [...s.cssRules])
            .find((r) => r instanceof CSSFontFaceRule) as CSSFontFaceRule;
          const of = (k: string) => rule.style.getPropertyValue(k);
          const face = new FontFace("Archivo", of("src"), {
            weight: of("font-weight"),
            stretch: of("font-stretch"),
            display: "block",
          });
          document.fonts.add(await face.load());
        }
        await raf();
        if (mode === "forced+relayout") {
          document.documentElement.style.fontFamily = "serif";
          document.body.style.fontFamily = "serif";
          await raf();
          document.documentElement.style.fontFamily = "";
          document.body.style.fontFamily = "";
          await raf();
        }
        const tops = () =>
          Object.fromEntries(
            ["#map", ".listing-controls", "#packs", "#table", "#about"].map((s) => [
              s,
              (document.querySelector(s)?.getBoundingClientRect().top ?? 0) + scrollY,
            ]),
          );
        const a = tops();
        const autos = [...document.querySelectorAll<HTMLElement>("main *")].filter(
          (e) => getComputedStyle(e).contentVisibility === "auto",
        );
        const h0 = autos.map((e) => e.getBoundingClientRect().height);
        for (const e of autos) e.style.contentVisibility = "visible";
        await raf();
        const b = tops();
        const probe = document.body.appendChild(document.createElement("span"));
        probe.textContent = "The main zip doesn't run as smoothly as the laptop and top-pocket zips";
        probe.style.cssText = "position:absolute;white-space:nowrap;font-size:16px";
        return {
          statusBefore,
          status: [...document.fonts].map((f) => `${f.status}/${f.display}`).join(","),
          probe: probe.getBoundingClientRect().width,
          dpr: devicePixelRatio,
          off: Object.fromEntries(Object.keys(a).map((k) => [k, Math.round((b[k] ?? 0) - (a[k] ?? 0))])),
          each: autos
            .map(
              (e, i) =>
                `${e.id || e.className || e.tagName}:${Math.round(h0[i] ?? 0)}>${Math.round(e.getBoundingClientRect().height)}`,
            )
            .join(" "),
        };
      }, mode);
      console.log(
        "DIAG",
        width,
        mode,
        JSON.stringify({
          before,
          after: [
            await fonts("h1"),
            await fonts("header"),
            await fonts("#packs .card"),
            await fonts("#packs .card li"),
          ],
          ...out,
        }),
      );
    });
