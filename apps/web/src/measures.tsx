import { Show } from "solid-js";
import { formatCapacity, formatGrams } from "./format.ts";
import { formatCm } from "./listing-view.ts";
import type { ImperialWeight } from "./scripts/units.ts";
import { formatImperial, formatPounds } from "./scripts/units.ts";
import type { Range } from "./view.ts";
import { formatGramsPerLitre } from "./view.ts";

/*
 * Measurements: one span per number, the canonical value in data-v, the metric text inside and the imperial text in
 * data-i (the scripts slice's markup contract; the boot snippet and controls script swap the two). The imperial text
 * is worked out here, at build time: the maker's own figure where the export carries one (docs/units.md, rule 1),
 * passed in as `imperial`, else a conversion of the metric figure. Volume is the exception: it reads in litres in
 * both unit systems (rule 5), so its span has no data-unit and no data-i.
 */

/** A weight in grams; `imperial` is its imperial text when the maker's own figure gives it. */
export const Weight = (props: { g: number; imperial?: string | undefined }) => (
  <span data-unit="g" data-v={String(props.g)} data-i={props.imperial ?? formatImperial("g", props.g)}>
    {formatGrams(props.g)}
  </span>
);
export const Litres = (props: { l: number }) => <span class="litres">{formatCapacity(props.l)}</span>;
export const PerLitre = (props: { v: number }) => (
  <span data-unit="gpl" data-v={props.v.toFixed(1)} data-i={formatImperial("gpl", props.v)}>
    {formatGramsPerLitre(props.v)}
  </span>
);
/**
 * A length in whole millimetres, shown in centimetres (rounded to the centimetre when converted from inches);
 * `imperial` is its imperial text when the maker's own inches give it.
 */
export const Length = (props: { mm: number; converted: boolean; imperial?: string | undefined }) => (
  <span data-unit="mm" data-v={String(props.mm)} data-i={props.imperial ?? formatImperial("mm", props.mm)}>
    {formatCm(props.mm, props.converted)}
  </span>
);

/**
 * Two formatted measurements as one range. A shared unit is written once, joined by a closed en dash ("520–1 480 g")
 * or the given word; ends in different units ("12.0 oz – 1.15 lb") keep both, spaced. Ends that read the same (two
 * weights a few grams apart can print the same pounds) are one figure, never "1.76–1.76 lb".
 */
export function formatRange(low: string, high: string, join = "\u2013"): string {
  if (low === high) return low;
  // The unit starts at the first narrow no-break space that no digit follows (one between thousands has a digit).
  const unit = (text: string) => text.slice(text.search(/\u202f\D/));
  if (unit(low) === unit(high)) return `${low.slice(0, -unit(low).length)}${join}${high}`;
  return `${low}${join === "\u2013" ? " \u2013 " : join}${high}`;
}

/** A range's text in each unit system; CSS shows the copy for the current units, so no script converts it. */
function Both(props: { metric: string; imperial: string }) {
  return (
    <>
      <span class="u-m rng">{props.metric}</span>
      <span class="u-i rng">{props.imperial}</span>
    </>
  );
}

/** An imperial weight's text ("12.0 oz", "1.15 lb") in pounds, to compare two ends of a range. */
function inPounds(text: string): number {
  return Number.parseFloat(text) / (text.endsWith("oz") ? 16 : 1);
}

/** A build's weight in grams and in imperial as its tables show it (`formatPounds`), for `Spread`. */
export interface BuildPounds {
  grams: number;
  text: string;
}

/**
 * The ends of a weight range in imperial: the lowest and the highest of the builds' own figures as the tables show them
 * (rule 1), so every build's figure on the page falls inside the range, whichever way the makers' figures run against
 * the grams (Matador's 18 oz is 1.13 lb and Db's 1.15 lb, both 520 g: the range starts at 1.13 lb). Without the builds'
 * figures, the ends are converted from the grams. Ends of the same weight ("1.8 lb" and our "1.80 lb") are one figure.
 */
function imperialEnds(range: Range, pounds: readonly BuildPounds[] | undefined): [string, string] {
  const own = (pounds ?? []).filter((b) => b.grams >= range[0] && b.grams <= range[1]).map((b) => b.text);
  const ends = own.length > 0 ? own : [formatImperial("g", range[0]), formatImperial("g", range[1])];
  const low = ends.reduce((a, b) => (inPounds(b) < inPounds(a) ? b : a));
  const high = ends.reduce((a, b) => (inPounds(b) > inPounds(a) ? b : a));
  return [low, inPounds(low) === inPounds(high) ? low : high];
}

/**
 * The lowest to the highest weight or capacity; one measurement, convertible by the scripts, when the ends match in
 * both unit systems. A weight range has a copy in each unit system, its imperial ends from `pounds` (every build's own
 * figure, `poundsOf`) where it gives them, else converted (`imperialEnds`); a capacity reads in litres in both (rule
 * 5), so it has one copy. The metric range and every order still come from the grams (rule 3).
 */
export function Spread(props: { range: Range; unit: "g" | "l"; pounds?: readonly BuildPounds[] }) {
  const imperial = () => imperialEnds(props.range, props.pounds);
  const single = () => props.range[0] === props.range[1] && (props.unit === "l" || imperial()[0] === imperial()[1]);
  return (
    <Show
      when={!single()}
      fallback={
        props.unit === "g" ? <Weight g={props.range[0]} imperial={imperial()[0]} /> : <Litres l={props.range[0]} />
      }
    >
      <Show
        when={props.unit === "g"}
        fallback={
          <span class="litres rng">{formatRange(formatCapacity(props.range[0]), formatCapacity(props.range[1]))}</span>
        }
      >
        <Both
          metric={formatRange(formatGrams(props.range[0]), formatGrams(props.range[1]))}
          imperial={formatRange(...imperial())}
        />
      </Show>
    </Show>
  );
}

/** Every build's weight in grams and its imperial figure as the tables show it, for `Spread`. */
export function poundsOf(
  builds: readonly { weightGrams: number; imperialWeight: ImperialWeight }[],
): readonly BuildPounds[] {
  return builds.map((b) => ({ grams: b.weightGrams, text: formatPounds(b.imperialWeight) }));
}

/** Text that reads differently in each unit system: one copy when the two agree, else both and CSS shows one. */
export function ByUnits(props: { metric: string; imperial: string }) {
  return (
    <Show when={props.metric !== props.imperial} fallback={props.metric}>
      <Show when={props.metric}>
        <span class="u-m">{props.metric}</span>
      </Show>
      <Show when={props.imperial}>
        <span class="u-i">{props.imperial}</span>
      </Show>
    </Show>
  );
}

/**
 * A grams-per-litre range, low to high in each unit system: litres per pound is its inverse, so the imperial copy
 * lists the ends the other way round. `sep` is a word to join the ends with in place of the en dash.
 */
export function PerLitreRange(props: { range: Range; sep?: string }) {
  // `data-v` carries one decimal; the imperial figure is worked from it, as the scripts work a single one.
  const imperial = (v: number) => formatImperial("gpl", Number(v.toFixed(1)));
  return (
    <Show when={props.range[0] !== props.range[1]} fallback={<PerLitre v={props.range[0]} />}>
      <Both
        metric={formatRange(formatGramsPerLitre(props.range[0]), formatGramsPerLitre(props.range[1]), props.sep)}
        imperial={formatRange(imperial(props.range[1]), imperial(props.range[0]), props.sep)}
      />
    </Show>
  );
}
