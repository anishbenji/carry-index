import type { BagEndpoint, BagSummary } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { Unverified } from "./Card.tsx";
import { formatGrams } from "./format.ts";
import { formatPrice } from "./listing-view.ts";
import { PerLitre, Weight } from "./measures.tsx";
import { formatImperial, formatPounds } from "./scripts/units.ts";
import type { Mark, Range } from "./view.ts";
import { formatGramsPerLitre, rangeMark } from "./view.ts";

interface Figure {
  text: string;
  marks: readonly Mark[];
  unverified?: boolean;
  converted?: boolean;
  decidingGrams?: readonly number[];
}

function MarkGlyph(props: { mark: Mark; primary: boolean }) {
  return (
    <span class={props.primary ? "mk" : `mk ${props.mark}`} aria-hidden="true">
      {props.mark === "best" ? "●" : "○"}
    </span>
  );
}

function FigureNotes(props: { figure: Figure }) {
  return (
    <>
      <Show when={props.figure.converted}>
        <span class="cv"> converted</span>
      </Show>
      <For each={props.figure.decidingGrams ?? []}>
        {(grams) => <span class="cv deciding-grams"> ({formatGrams(grams)} each)</span>}
      </For>
      <Unverified when={props.figure.unverified ?? false} />
      <For each={props.figure.marks}>
        {(mark) => <span class="vh">{mark === "best" ? " (best)" : " (weakest)"}</span>}
      </For>
    </>
  );
}

function FigureValue(props: { figure: Figure; children: JSX.Element }) {
  const primary = () => (props.figure.marks.includes("best") ? "best" : (props.figure.marks[0] ?? ""));
  return (
    <span class={`figure ${primary()}`.trimEnd()}>
      <For each={props.figure.marks}>{(mark) => <MarkGlyph mark={mark} primary={mark === primary()} />}</For>
      {props.children}
      <FigureNotes figure={props.figure} />
    </span>
  );
}

const withoutUnit = (text: string): string => text.replace(/\u202f(?:g|lb|g\/L|L\/lb)$/, "");

function Figures(props: { figures: readonly Figure[]; join?: string }) {
  const join = () => {
    if (props.join !== undefined) return props.join;
    const first = props.figures[0];
    return first && (first.converted || first.unverified || first.decidingGrams?.length) ? " – " : "–";
  };
  return (
    <For each={props.figures}>
      {(figure, i) => (
        <>
          {i() === 0 ? "" : join()}
          <FigureValue figure={figure}>
            {join() === "–" && i() < props.figures.length - 1 ? withoutUnit(figure.text) : figure.text}
          </FigureValue>
        </>
      )}
    </For>
  );
}

const marked = (values: readonly number[], range: Range): Mark[] =>
  [...new Set(values.map((value) => rangeMark(value, range)))].filter(Boolean);

function weightFigure(
  endpoint: BagEndpoint<number>,
  units: "metric" | "imperial",
  global: Range,
  tied: ReadonlySet<number>,
): Figure {
  const imperial = units === "imperial";
  const versions = endpoint.versions;
  const weights = [...new Set(versions.map((b) => b.weightGrams))];
  return {
    text: imperial ? formatPounds(versions[0].imperialWeight) : formatGrams(endpoint.value),
    marks: marked(weights, global),
    unverified: versions.some((b) => b.weightSource === null),
    converted: versions.some((b) => (imperial ? b.imperialWeight.converted : b.converted.weight)),
    decidingGrams: imperial ? weights.filter((g) => rangeMark(g, global) && tied.has(g)) : [],
  };
}

export function WeightFigures(props: { summary: BagSummary; global: Range; tied: ReadonlySet<number> }) {
  const [low, high] = props.summary.weight;
  const [poundsLow, poundsHigh] = props.summary.pounds;
  const metric = weightFigure(low, "metric", props.global, props.tied);
  const imperial = weightFigure(poundsLow, "imperial", props.global, props.tied);
  if (low === high && poundsLow === poundsHigh) {
    const figure = { ...metric, converted: false };
    return (
      <FigureValue figure={figure}>
        <Weight g={low.value} imperial={imperial.text} />
        <Show when={metric.converted}>
          <span class="cv u-m"> converted</span>
        </Show>
        <Show when={imperial.converted || (imperial.decidingGrams?.length ?? 0) > 0}>
          <span class="u-i">
            <FigureNotes figure={{ ...imperial, marks: [], unverified: false }} />
          </span>
        </Show>
      </FigureValue>
    );
  }
  const pounds =
    poundsLow === poundsHigh ? [imperial] : [imperial, weightFigure(poundsHigh, "imperial", props.global, props.tied)];
  // The maker's pounds can put a metric best or weakest figure between the two imperial endpoints.
  const interiorMarks = props.summary.poundValues.filter(
    (figure) =>
      figure !== poundsLow &&
      figure !== poundsHigh &&
      figure.versions.some((b) => rangeMark(b.weightGrams, props.global)),
  );
  return (
    <>
      <span class="u-m">
        <Figures figures={low === high ? [metric] : [metric, weightFigure(high, "metric", props.global, props.tied)]} />
      </span>
      <span class="u-i">
        <Figures figures={pounds} />
        <For each={interiorMarks}>
          {(endpoint) => {
            const figure = weightFigure(endpoint, "imperial", props.global, props.tied);
            return (
              <>
                {", "}
                <FigureValue figure={figure}>{figure.text}</FigureValue>
              </>
            );
          }}
        </For>
      </span>
    </>
  );
}

export function RateFigures(props: { range: BagSummary["gramsPerLitre"]; global: Range }) {
  const [low, high] = props.range;
  const figure = (value: number, text: string): Figure => ({ text, marks: marked([value], props.global) });
  if (low === high) {
    return (
      <FigureValue figure={figure(low.value, "")}>
        <PerLitre v={low.value} />
      </FigureValue>
    );
  }
  const first = formatImperial("gpl", high.value);
  const last = formatImperial("gpl", low.value);
  const imperial =
    first === last
      ? [{ text: first, marks: marked([high.value, low.value], props.global) }]
      : [figure(high.value, first), figure(low.value, last)];
  return (
    <>
      <span class="u-m">
        <Figures
          figures={[
            figure(low.value, formatGramsPerLitre(low.value)),
            figure(high.value, formatGramsPerLitre(high.value)),
          ]}
        />
      </span>
      <span class="u-i">
        <Figures figures={imperial} />
      </span>
    </>
  );
}

export function PriceFigures(props: { summary: BagSummary; global?: Range | undefined }) {
  const { prices, priced, count } = props.summary;
  const figure = ({ value, versions }: BagEndpoint<number>, currency: string): Figure => ({
    text: formatPrice({ amount: value, currency }),
    marks: props.global ? marked([value], props.global) : [],
    unverified: versions.some((b) => b.priceSource === null),
  });

  const price = prices[0];
  const figures =
    prices.length === 1 && price
      ? [...new Set(price.range)].map((end) => figure(end, price.currency))
      : prices.flatMap(({ values, currency }) => values.map((value) => figure(value, currency)));
  return (
    <>
      <Show when={figures.length > 0} fallback="–">
        <Figures figures={figures} join={prices.length === 1 ? "\u00a0– " : " / "} />
      </Show>
      <Show when={count > 1 && priced < count}>
        <span class="cv priced">
          {" "}
          {priced} of {count} priced
        </span>
      </Show>
    </>
  );
}
