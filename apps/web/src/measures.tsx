import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { formatCapacity, formatGrams } from "./format.ts";
import { formatCm } from "./listing-view.ts";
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

export function Spread(props: { range: Range; as: (props: { n: number }) => JSX.Element }) {
  return (
    <Show when={props.range[0] !== props.range[1]} fallback={props.as({ n: props.range[0] })}>
      {props.as({ n: props.range[0] })} – {props.as({ n: props.range[1] })}
    </Show>
  );
}
export const asWeight = (p: { n: number }) => <Weight g={p.n} />;
export const asLitres = (p: { n: number }) => <Litres l={p.n} />;

/**
 * A grams-per-litre range, low to high in each unit system: litres per pound is its inverse, so the imperial copy
 * lists the ends the other way round. CSS shows the copy for the current units. `sep` joins the ends.
 */
export function PerLitreRange(props: { range: Range; sep?: string }) {
  const sep = props.sep ?? " – ";
  return (
    <Show when={props.range[0] !== props.range[1]} fallback={<PerLitre v={props.range[0]} />}>
      <span class="u-m">
        <PerLitre v={props.range[0]} />
        {sep}
        <PerLitre v={props.range[1]} />
      </span>
      <span class="u-i">
        <PerLitre v={props.range[1]} />
        {sep}
        <PerLitre v={props.range[0]} />
      </span>
    </Show>
  );
}
