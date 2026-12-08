import { chromium, test } from "@playwright/test";

// Throwaway diagnosis for #98, never merged: which setting gives CI the letter widths of phones and Macs.
for (const how of ["plain", "scale2", "geometric", "hinting-none"])
  for (const [width, units] of [
    [320, "metric"],
    [1024, "metric"],
    [1280, "imperial"],
  ] as const)
    test(`diag ${how} ${width}`, async ({ baseURL }) => {
      const browser = await chromium.launch({ args: how === "hinting-none" ? ["--font-render-hinting=none"] : [] });
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        deviceScaleFactor: how === "scale2" ? 2 : 1,
      });
      await page.addInitScript((v) => localStorage.setItem("cj-units", v), units);
      await page.goto(`${baseURL}/uhmwpe-backpacks`, { waitUntil: "load" });
      const out = await page.evaluate(async (how) => {
        const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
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
        if (how === "geometric") document.documentElement.style.textRendering = "geometricPrecision";
        await raf();
        const y = (s: string) => (document.querySelector(s)?.getBoundingClientRect().top ?? 0) + scrollY;
        const a = [y("#table"), y("#about")];
        for (const e of document.querySelectorAll<HTMLElement>("main *"))
          if (getComputedStyle(e).contentVisibility === "auto") e.style.contentVisibility = "visible";
        await raf();
        const probe = document.body.appendChild(document.createElement("span"));
        probe.textContent = "The main zip doesn't run as smoothly as the laptop and top-pocket zips";
        probe.style.cssText = "position:absolute;white-space:nowrap;font-size:16px";
        return `probe ${probe.getBoundingClientRect().width.toFixed(2)} table ${Math.round(y("#table") - (a[0] ?? 0))} about ${Math.round(y("#about") - (a[1] ?? 0))}`;
      }, how);
      console.log("DIAG2", how, width, out);
      await browser.close();
    });
