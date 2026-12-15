import { Show } from "solid-js";
import { formatCapacity, formatGrams, formatRange } from "./format.ts";
import { formatCm } from "./listing-view.ts";
import { formatImperial } from "./scripts/units.ts";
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

/** A range's text in each unit system; CSS shows the copy for the current units, so no script converts it. */
function Both(props: { metric: string; imperial: string }) {
  return (
    <>
      <span class="u-m rng">{props.metric}</span>
      <span class="u-i rng">{props.imperial}</span>
    </>
  );
}

/** The imperial range uses the independent ends of the makers' published pounds. */
export function WeightSpread(props: { grams: Range; pounds: readonly [string, string] }) {
  const [low, high] = props.grams;
  const [poundsLow, poundsHigh] = props.pounds;
  return low === high && poundsLow === poundsHigh ? (
    <Weight g={low} imperial={poundsLow} />
  ) : (
    <Both metric={formatRange(formatGrams(low), formatGrams(high))} imperial={formatRange(poundsLow, poundsHigh)} />
  );
}

export function VolumeSpread(props: { range: Range }) {
  return props.range[0] === props.range[1] ? (
    <Litres l={props.range[0]} />
  ) : (
    <span class="litres rng">{formatRange(formatCapacity(props.range[0]), formatCapacity(props.range[1]))}</span>
  );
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
