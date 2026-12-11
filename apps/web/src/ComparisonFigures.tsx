import type { BagSummary, PublicBuild } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { Unverified } from "./Card.tsx";
import type { ComparisonRow, comparisonExtrema, Figure, Range } from "./comparison-marks.ts";
import {
  figureJoin,
  figureText,
  IMPERIAL_CONVERTED,
  METRIC_CONVERTED,
  markGlyph,
  markLabel,
  priceFigures,
  primaryMark,
  rateFigures,
  WEIGHT_UNVERIFIED,
  weightFigures,
} from "./comparison-marks.ts";
import { formatGrams } from "./format.ts";
import { formatPrice } from "./listing-view.ts";
import { PerLitre, Weight } from "./measures.tsx";
import { formatPounds } from "./scripts/units.ts";

export function comparisonRow(summary: BagSummary): ComparisonRow {
  const weight = (build: PublicBuild): ComparisonRow[0][number] => [
    build.weightGrams,
    build.imperialWeight.pounds,
    formatPounds(build.imperialWeight),
    (build.converted.weight ? METRIC_CONVERTED : 0) |
      (build.imperialWeight.converted ? IMPERIAL_CONVERTED : 0) |
      (build.weightSource === null ? WEIGHT_UNVERIFIED : 0),
  ];
  const prices = summary.prices.flatMap(({ currency, range, values }) =>
    [...new Set(summary.prices.length === 1 ? range : values)].map(
      ({ value, versions }) => [value, currency, versions.some((build) => build.priceSource === null)] as const,
    ),
  );
  return [
    [weight(summary.versions[0]), ...summary.versions.slice(1).map(weight)],
    [summary.gramsPerLitre[0].value, summary.gramsPerLitre[1].value],
    prices,
    summary.priced,
  ];
}

function FigureNotes(props: { figure: Figure }) {
  return (
    <>
      <Show when={props.figure.converted}>
        <span class="cv"> converted</span>
      </Show>
      <For each={props.figure.imperialGrams ?? []}>
        {(grams) => {
          const note = ` (${formatGrams(grams)} each)`;
          const shown = props.figure.decidingGrams?.includes(grams);
          return (
            <span class={shown ? "cv deciding-grams" : undefined} data-deciding-grams={grams} data-mark-text={note}>
              {shown ? note : ""}
            </span>
          );
        }}
      </For>
      <Unverified when={props.figure.unverified ?? false} />
      <For each={props.figure.marks}>{(mark) => <span class="vh">{markLabel(mark)}</span>}</For>
    </>
  );
}

function FigureValue(props: { figure: Figure; children: JSX.Element }) {
  const primary = () => primaryMark(props.figure.marks);
  return (
    <span class={`figure ${primary()}`.trimEnd()} data-mark-values={props.figure.values.join(",")}>
      <For each={props.figure.marks}>
        {(mark) => (
          <span class={mark === primary() ? "mk" : `mk ${mark}`} aria-hidden="true">
            {markGlyph(mark)}
          </span>
        )}
      </For>
      {props.children}
      <FigureNotes figure={props.figure} />
    </span>
  );
}

function Figures(props: { figures: readonly Figure[]; join?: string }) {
  const join = () => props.join ?? figureJoin(props.figures);
  const first = props.figures[0];
  const variableJoin =
    props.figures.length > 1 && first?.imperialGrams?.length && !first.converted && !first.unverified;
  return (
    <For each={props.figures}>
      {(figure, i) => {
        const compact = figureText(figure, "–", true);
        return (
          <>
            {i() === 0 ? "" : variableJoin ? <span data-mark-join>{join()}</span> : join()}
            <FigureValue figure={figure}>
              {variableJoin && i() === 0 ? (
                <>
                  {compact}
                  <span data-mark-suffix={figure.text.slice(compact.length)}>
                    {join() === "–" ? "" : figure.text.slice(compact.length)}
                  </span>
                </>
              ) : (
                figureText(figure, join(), i() < props.figures.length - 1)
              )}
            </FigureValue>
          </>
        );
      }}
    </For>
  );
}

export function WeightFigures(props: { weights: ComparisonRow[0]; global: ReturnType<typeof comparisonExtrema> }) {
  const { metric, imperial, interior } = weightFigures(props.weights, props.global);
  const [first] = metric;
  const [pounds] = imperial;
  if (metric.length === 1 && imperial.length === 1 && first && pounds) {
    return (
      <FigureValue figure={{ ...first, converted: false }}>
        <Weight g={props.weights[0][0]} imperial={pounds.text} />
        <Show when={first.converted}>
          <span class="cv u-m"> converted</span>
        </Show>
        <span class="u-i">
          <FigureNotes figure={{ ...pounds, marks: [], unverified: false }} />
        </span>
      </FigureValue>
    );
  }
  return (
    <>
      <span class="u-m">
        <Figures figures={metric} />
      </span>
      <span class="u-i">
        <Figures figures={imperial} />
        <For each={interior}>
          {(figure) => (
            <span data-mark-interior hidden={figure.marks.length === 0}>
              {", "}
              <FigureValue figure={figure}>{figure.text}</FigureValue>
            </span>
          )}
        </For>
      </span>
    </>
  );
}

export function RateFigures(props: { range: Range; global: Range }) {
  const { metric, imperial } = rateFigures(props.range, props.global);
  const [first] = metric;
  if (first && props.range[0] === props.range[1]) {
    return (
      <FigureValue figure={first}>
        <PerLitre v={props.range[0]} />
      </FigureValue>
    );
  }
  return (
    <>
      <span class="u-m">
        <Figures figures={metric} />
      </span>
      <span class="u-i">
        <Figures figures={imperial} />
      </span>
    </>
  );
}

export function PriceFigures(props: {
  prices: ComparisonRow[2];
  priced: number;
  count: number;
  global?: Range | undefined;
}) {
  const figures = priceFigures(props.prices, props.global, (amount, currency) => formatPrice({ amount, currency }));
  const currencies = new Set(props.prices.map(([, currency]) => currency));
  return (
    <>
      <Show when={figures.length > 0} fallback="–">
        <Figures figures={figures} join={currencies.size === 1 ? "\u00a0– " : " / "} />
      </Show>
      <Show when={props.count > 1 && props.priced < props.count}>
        <span class="cv priced">
          {" "}
          {props.priced} of {props.count} priced
        </span>
      </Show>
    </>
  );
}
