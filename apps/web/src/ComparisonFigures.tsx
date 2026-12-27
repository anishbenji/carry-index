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
  WEIGHT_OTHER_SOURCE,
  WEIGHT_UNVERIFIED,
  weightFigures,
} from "./comparison-marks.ts";
import { formatGrams } from "./format.ts";
import { dollarAmount, formatDollars } from "./listing-view.ts";
import { PerLitre, Weight } from "./measures.tsx";
import { formatPounds } from "./scripts/units.ts";
import { valuesOf } from "./view.ts";

export function comparisonRow(summary: BagSummary): ComparisonRow {
  const weight = (build: PublicBuild): ComparisonRow[0][number] => [
    build.weightGrams,
    build.imperialWeight.pounds,
    formatPounds(build.imperialWeight),
    (build.converted.weight ? METRIC_CONVERTED : 0) |
      (build.imperialWeight.converted ? IMPERIAL_CONVERTED : 0) |
      (build.weightSource === null ? WEIGHT_UNVERIFIED : 0) |
      (build.weightFrom ? WEIGHT_OTHER_SOURCE : 0),
  ];
  const priced = summary.current.flatMap(({ listPrice, priceSource }) =>
    listPrice
      ? [{ dollars: dollarAmount(listPrice), unverified: priceSource === null, converted: Boolean(listPrice.rate) }]
      : [],
  );
  const dollars = priced.map((price) => price.dollars);
  const ends = new Set(dollars.length > 0 ? [Math.min(...dollars), Math.max(...dollars)] : []);
  const prices = [...ends].map((end) => {
    const same = priced.filter((price) => price.dollars === end);
    return [end, same.some((price) => price.unverified), same.some((price) => price.converted)] as const;
  });
  return [
    [weight(summary.current[0]), ...summary.current.slice(1).map(weight)],
    valuesOf(summary.gramsPerLitre) ?? [],
    prices,
  ];
}

/** Units rule 2 in a table: a star on a figure we worked out, in the unit system that shows it. `ConvertedNote` explains it. */
export function Converted(props: { when: boolean | undefined; units?: "u-m" | "u-i" }) {
  const star = () => (
    <>
      <span class="star" aria-hidden="true">
        *
      </span>
      <span class="sr-only"> converted</span>
    </>
  );
  return <Show when={props.when}>{props.units ? <span class={props.units}>{star()}</span> : star()}</Show>;
}

/**
 * What the star means, shown in the unit systems with a starred figure on screen: with both unit classes it shows in
 * neither, until a filter brings one in. `units`: any version's weight is ours, drawn or not. `weightFrom`: for each
 * weight that is ours, whether another source than the maker gave the figure it was worked out from.
 */
export function ConvertedNote(props: {
  metric: boolean;
  imperial: boolean;
  units?: boolean;
  price?: boolean;
  weightFrom: readonly boolean[];
}) {
  const from = [(props.units ?? (props.metric || props.imperial)) && "units", props.price && "currency"].filter(
    Boolean,
  );
  const maker = props.price || !props.weightFrom.every(Boolean) || props.weightFrom.length === 0;
  const whose = [maker && "maker’s", props.weightFrom.some(Boolean) && "source’s"].filter(Boolean).join(" or ");
  const cls = ["sub", !props.imperial && !props.price && "u-m", !props.metric && !props.price && "u-i"];
  return (
    <Show when={from.length > 0}>
      <p class={cls.filter(Boolean).join(" ")}>{`* Converted from the ${whose} own ${from.join(" or ")}.`}</p>
    </Show>
  );
}

function FigureNotes(props: { figure: Figure; possibleTies?: ReadonlySet<number> | undefined }) {
  const candidates = () =>
    (props.figure.imperialGrams ?? []).filter((g) => !props.possibleTies || props.possibleTies.has(g));
  return (
    <>
      <Converted when={props.figure.converted} />
      <For each={candidates()}>
        {(grams) => {
          const tied = props.figure.decidingGrams?.includes(grams) ?? false;
          const text = ` (${formatGrams(grams)} each)`;
          return (
            <span class={tied ? "cv deciding-grams" : undefined} data-deciding-grams={grams} data-mark-text={text}>
              {tied ? text : ""}
            </span>
          );
        }}
      </For>
      <Unverified when={props.figure.unverified ?? false} />
      <For each={props.figure.marks}>{(mark) => <span class="vh">{markLabel(mark)}</span>}</For>
    </>
  );
}

function FigureValue(props: {
  figure: Figure;
  markValues?: boolean | undefined;
  possibleTies?: ReadonlySet<number> | undefined;
  children: JSX.Element;
}) {
  const primary = () => primaryMark(props.figure.marks);
  return (
    <span
      class={`figure ${primary()}`.trimEnd()}
      data-mark-values={props.markValues ? props.figure.values.join(",") : undefined}
    >
      <For each={props.figure.marks}>
        {(mark) => (
          <span class={mark === primary() ? "mk" : `mk ${mark}`} aria-hidden="true">
            {markGlyph(mark)}
          </span>
        )}
      </For>
      {props.children}
      <FigureNotes figure={props.figure} possibleTies={props.possibleTies} />
    </span>
  );
}

function Figures(props: {
  figures: readonly Figure[];
  join?: string;
  markValues?: boolean | undefined;
  possibleTies?: ReadonlySet<number> | undefined;
}) {
  const join = () => props.join ?? figureJoin(props.figures);
  const first = props.figures[0];
  const variableJoin =
    props.figures.length > 1 &&
    Boolean(first?.imperialGrams?.some((g) => !props.possibleTies || props.possibleTies.has(g))) &&
    !first?.unverified;
  return (
    <For each={props.figures}>
      {(figure, i) => {
        const compact = figureText(figure, "–", true);
        return (
          <>
            {i() === 0 ? "" : variableJoin ? <span data-mark-join>{join()}</span> : join()}
            {i() > 0 && (variableJoin || join() === "–") ? <wbr /> : ""}
            <FigureValue figure={figure} markValues={props.markValues} possibleTies={props.possibleTies}>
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

export function WeightFigures(props: {
  weights: ComparisonRow[0];
  global: ReturnType<typeof comparisonExtrema>;
  possibleTies?: ReadonlySet<number> | undefined;
}) {
  const { metric, imperial, interior } = weightFigures(props.weights, props.global);
  const [first] = metric;
  const [pounds] = imperial;
  if (metric.length === 1 && imperial.length === 1 && first && pounds) {
    const hasTie = pounds.imperialGrams?.some((g) => !props.possibleTies || props.possibleTies.has(g)) ?? false;
    return (
      <FigureValue figure={{ ...first, converted: false }}>
        <Weight g={props.weights[0][0]} imperial={pounds.text} />
        <Converted when={first.converted} units="u-m" />
        <Show when={pounds.converted || hasTie}>
          <span class="u-i">
            <FigureNotes figure={{ ...pounds, marks: [], unverified: false }} possibleTies={props.possibleTies} />
          </span>
        </Show>
      </FigureValue>
    );
  }
  return (
    <>
      <span class="u-m">
        <Figures figures={metric} />
      </span>
      <span class="u-i">
        <Figures figures={imperial} markValues possibleTies={props.possibleTies} />
        <For each={interior}>
          {(figure) => (
            <span data-mark-interior hidden={figure.marks.length === 0}>
              {", "}
              <FigureValue figure={figure} markValues possibleTies={props.possibleTies}>
                {figure.text}
              </FigureValue>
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
  const exact =
    Number(props.range[0].toFixed(1)) === props.range[0] && Number(props.range[1].toFixed(1)) === props.range[1];
  if (first && props.range[0] === props.range[1]) {
    return (
      <FigureValue figure={first} markValues={!exact}>
        <PerLitre v={props.range[0]} />
      </FigureValue>
    );
  }
  return (
    <>
      <span class="u-m">
        <Figures figures={metric} markValues={!exact} />
      </span>
      <span class="u-i">
        <Figures figures={imperial} markValues />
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
  const figures = priceFigures(props.prices, props.global, formatDollars);
  return (
    <>
      <Show when={figures.length > 0} fallback="–">
        <Figures figures={figures} join={"\u00a0– "} />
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
