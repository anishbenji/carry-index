import { describe, expect, it } from "vitest";
import { chartReferenceLabelFindings } from "../src/chart-labels.ts";

const page = (inner: string) =>
  `<!DOCTYPE html><html><body><p>Weighs 1.2 kg</p><svg class="chart" role="img" viewBox="0 0 10 10">${inner}</svg></body></html>`;

describe("chartReferenceLabelFindings", () => {
  it("passes round reference labels in either unit and the half-pound ticks", () => {
    const html = page(
      [
        '<text class="tick u-m">400 g</text>',
        '<text class="tick u-i">1.0 lb</text>',
        '<text class="tick u-i">1.5 lb</text>',
        '<text class="tick">25 L</text>',
        '<text class="ray-l u-m">60 g/L</text>',
        '<text class="ray-l u-i">7 L/lb</text>',
        '<text class="axis u-i">Volume (litres) · weight in pounds</text>',
      ].join(""),
    );
    expect(chartReferenceLabelFindings(html)).toEqual([]);
  });

  it("fails a density line labelled with a converted value", () => {
    const html = page('<text class="ray-l u-i" x="1" y="2">7.6 L/lb</text><text class="ray-l u-i">30.2 L/lb</text>');
    expect(chartReferenceLabelFindings(html)).toEqual([
      { label: "7.6 L/lb", match: "7.6 L/lb" },
      { label: "30.2 L/lb", match: "30.2 L/lb" },
    ]);
  });

  it("fails converted gridline and tick values in every unit it knows, whatever the label's class", () => {
    const labels = ["12.5 g/L", "0.9 kg", "1.3 lb", "2.25 lb", "17.6 oz", "4.5 L", "250.5 g", "26.4L"];
    const html = page(labels.map((label) => `<text class="whatever">${label}</text>`).join(""));
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(labels);
  });

  it("allows exact quarter-pound ticks only on the pouches page", () => {
    const html = page("<text>0.25 lb</text><text>0.50 lb</text><text>0.75 lb</text><text>0.30 lb</text>");
    const rejected = (file: string) => chartReferenceLabelFindings(html, file).map((f) => f.label);
    expect(rejected("pouches.html")).toEqual(["0.30 lb"]);
    for (const file of ["slings.html", "backpacks.html", "bags/pouches.html"]) {
      expect(rejected(file)).toEqual(["0.25 lb", "0.75 lb", "0.30 lb"]);
    }
  });

  it("allows only exact half pounds as decimal pound ticks", () => {
    const html = page("<text>2.0 lb</text><text>2.5 lb</text><text>2.50 lb</text><text>2.4 lb</text>");
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(["2.4 lb"]);
  });

  it("allows a half litre only at the ends of what a broken axis leaves out, in that whole caption", () => {
    const allowed = ["14–22.5 L omitted", "13.5–22 L omitted", "0.5–1.5 L omitted", "14–22 L omitted"];
    const refused = [
      "4.5 L",
      "22.5 L omitted",
      "14–22.4 L omitted",
      "14.25–22.5 L omitted",
      "14–22.50 L omitted",
      "14–22.0 L omitted",
      "14-22.5 L omitted",
      "14–22.5 L",
      "14–22.5 g omitted",
      "14–22.5 L/lb omitted",
      "14–22.5 L omitted here",
      "About 14–22.5 L omitted",
    ];
    const html = page([...allowed, ...refused].map((label) => `<text>${label}</text>`).join(""));
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(refused);
  });

  it("reads a label's own text: nested tspans count, a tooltip title does not, entities are decoded", () => {
    const html = page(
      "<text><tspan>3.2</tspan> <tspan>kg</tspan></text><text>20 L<title>about 20.3 L</title></text><text>1&#46;5 oz</text>",
    );
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(["3.2 kg", "1.5 oz"]);
  });

  it("skips a title tooltip beside nested tspans and joins tspan text", () => {
    const html = page(
      [
        "<text><title>2.5 lb tooltip</title><tspan>15 g/L</tspan></text>",
        "<text><title>2.5 lb tooltip</title><tspan>7.6 </tspan><tspan>L/lb</tspan></text>",
        "<text><tspan>30.2 </tspan><tspan>L/lb</tspan></text>",
      ].join(""),
    );
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(["7.6 L/lb", "30.2 L/lb"]);
  });

  it("handles title tag variants and boundary inputs: uppercase, attributes, self-closing, unclosed, empty", () => {
    const html = page(
      [
        "<text></text>",
        '<text><TITLE lang="en">1.1 kg</TITLE \n>20 L<title>2.2 kg</title></text>',
        "<text>\u0130<title>1.8 kg</title>20 L</text>",
        "<text><title>1.1 kg </titlebar> 1.9 kg</title>20 L</text>",
        "<text><titlebar>3.3 kg</titlebar></text>",
        "<text><title/>4.4 kg</title></text>",
        "<text><title>5.5 kg</text>",
      ].join(""),
    );
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(["3.3 kg", "4.4 kg", "5.5 kg"]);
  });

  it("decodes entities before it collapses spaces, so an encoded narrow space reads as the page shows it", () => {
    const html = page(
      "<text>1.5&#8239;lb</text><text>1.5&#x202f;lb</text><text>1.5 lb</text><text>1.3&#x202F;lb</text>",
    );
    expect(chartReferenceLabelFindings(html)).toEqual([{ label: "1.3 lb", match: "1.3 lb" }]);
  });

  it("reads every named space entity as a space", () => {
    const html = page("<text>7.6&thinsp;L/lb</text><text>1.5&thinsp;lb</text><text>2.2&ThinSpace;kg</text>");
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(["7.6 L/lb", "2.2 kg"]);
  });

  it("reads a malformed numeric entity as written instead of throwing", () => {
    const html = page("<text>&#x110000; 2.2 kg</text><text>&#0;</text><text>&#99999999999;</text>");
    expect(chartReferenceLabelFindings(html)).toEqual([{ label: "&#x110000; 2.2 kg", match: "2.2 kg" }]);
  });

  it("matches a unit only as a whole word, plural pounds and spelled-out grams included", () => {
    const html = page(
      ["v2.0 Layout", "1.5 gsm", "0.5 lbsx", "2.2 lbs", "1.5 grams", "3.3 gram", "1.2 kg."]
        .map((label) => `<text>${label}</text>`)
        .join(""),
    );
    expect(chartReferenceLabelFindings(html).map((f) => f.match)).toEqual([
      "2.2 lbs",
      "1.5 grams",
      "3.3 gram",
      "1.2 kg",
    ]);
  });

  it("leaves data labels (class lbl) and text outside an inline SVG alone", () => {
    const html = page('<text class="lbl">Pack 2.5 L</text>');
    expect(chartReferenceLabelFindings(html)).toEqual([]);
  });

  it("checks every inline SVG on the page", () => {
    const html = `${page("<text>20 L</text>")}<svg><text>1.7 kg</text></svg>`;
    expect(chartReferenceLabelFindings(html).map((f) => f.label)).toEqual(["1.7 kg"]);
  });
});
