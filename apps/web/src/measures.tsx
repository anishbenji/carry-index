import { Show } from "solid-js";
import { formatCapacity, formatGrams } from "./format.ts";
import { formatCm } from "./listing-view.ts";
import { formatImperial } from "./scripts/units.ts";
import type { Range } from "./view.ts";
import { formatGramsPerLitre } from "./view.ts";

/*
 * Measurements: one span per number, the canonical value in data-v, the metric text inside (the scripts slice's
 * markup contract; the boot snippet and controls script convert them to imperial).
 */

export const Weight = (props: { g: number }) => (
  <span data-unit="g" data-v={String(props.g)}>
    {formatGrams(props.g)}
  </span>
);
export const Litres = (props: { l: number }) => (
  <span data-unit="l" data-v={String(props.l)}>
    {formatCapacity(props.l)}
  </span>
);
export const PerLitre = (props: { v: number }) => (
  <span data-unit="gpl" data-v={props.v.toFixed(1)}>
    {formatGramsPerLitre(props.v)}
  </span>
);
/** A length in whole millimetres, shown in centimetres (rounded to the centimetre when converted from inches). */
export const Length = (props: { mm: number; converted: boolean }) => (
  <span data-unit="mm" data-v={String(props.mm)}>
    {formatCm(props.mm, props.converted)}
  </span>
);

/**
 * Two formatted measurements as one range. A shared unit is written once, joined by a closed en dash ("520–1 480 g")
 * or the given word; ends in different units ("12.0 oz – 1.15 lb") keep both, spaced.
 */
export function formatRange(low: string, high: string, join = "\u2013"): string {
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

const SPREADS = {
  g: { one: (v: number) => <Weight g={v} />, metric: formatGrams },
  l: { one: (v: number) => <Litres l={v} />, metric: formatCapacity },
} as const;

/** The lowest to the highest weight or capacity; one convertible measurement when they match. */
export function Spread(props: { range: Range; unit: keyof typeof SPREADS }) {
  const kind = () => SPREADS[props.unit];
  return (
    <Show when={props.range[0] !== props.range[1]} fallback={kind().one(props.range[0])}>
      <Both
        metric={formatRange(kind().metric(props.range[0]), kind().metric(props.range[1]))}
        imperial={formatRange(formatImperial(props.unit, props.range[0]), formatImperial(props.unit, props.range[1]))}
      />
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
