import { Show } from "solid-js";
import { ESTIMATE, formatCapacity, formatGrams, formatRange } from "./format.ts";
import { formatCm } from "./listing-view.ts";
import { formatImperial } from "./scripts/units.ts";
import type { Range } from "./view.ts";
import { formatGramsPerLitre } from "./view.ts";

/*
 * The boot snippet and controls swap the metric text inside each span with the imperial text in data-i.
 * Use the maker's own imperial figure when the export carries one (docs/units.md, rule 1), otherwise convert
 * the metric figure at build time. Volume stays in litres in both systems (rule 5), so it needs no alternate text.
 */

/**
 * A weight in grams; `imperial` is its imperial text when the maker's own figure gives it. `data-g` marks a weight the
 * scripts look for; a `repeat` of one, in the lines that compare versions, goes without.
 */
export const Weight = (props: { g: number; imperial?: string | undefined; repeat?: boolean }) => (
  <span data-g={props.repeat ? undefined : "1"} data-i={props.imperial ?? formatImperial("g", props.g)}>
    {formatGrams(props.g)}
  </span>
);
/** The words of an estimate stand outside `.litres`, whose text the script of `/bags` rewrites. */
const Volume = (props: { text: string; estimated?: boolean | undefined; range?: boolean }) => {
  const figure = () => <span class={props.range ? "litres rng" : "litres"}>{props.text}</span>;
  return props.estimated ? (
    <>
      {ESTIMATE.before}
      {figure()}
    </>
  ) : (
    figure()
  );
};
export const Litres = (props: { l: number; estimated?: boolean | undefined }) => (
  <Volume text={formatCapacity(props.l)} estimated={props.estimated} />
);
/** A table cell with no figure: a dash on screen, read out in words. */
export const NoFigure = () => (
  <>
    <span aria-hidden="true">–</span>
    <span class="sr-only">Not stated</span>
  </>
);
/** The smaller size of a version that also packs down, on a line of its own under its volume. */
export const CompressesTo = (props: { l: number | undefined }) => (
  <Show when={props.l}>
    {(litres) => (
      <>
        {" "}
        <span class="sub">compresses to {formatCapacity(litres())}</span>
      </>
    )}
  </Show>
);
/**
 * The larger size of a version that expands, on a line of its own under its volume. The comparison's column has room
 * for `short` alone on a phone: "to 65 L", still read out as "expands to 65 L".
 */
export const ExpandsTo = (props: { l: number | undefined; short?: boolean }) => (
  <Show when={props.l}>
    {(litres) => (
      <>
        {" "}
        <span class="sub">
          {props.short ? <span class="sr-only">expands </span> : "expands "}to {formatCapacity(litres())}
        </span>
      </>
    )}
  </Show>
);
export const PerLitre = (props: { v: number }) => (
  <span data-i={formatImperial("gpl", props.v)}>{formatGramsPerLitre(props.v)}</span>
);
/**
 * A length in whole millimetres, shown in centimetres (rounded to the centimetre when converted from inches);
 * `imperial` is its imperial text when the maker's own inches give it.
 */
export const Length = (props: { mm: number; converted: boolean; imperial?: string | undefined }) => (
  <span data-i={props.imperial ?? formatImperial("mm", props.mm)}>{formatCm(props.mm, props.converted)}</span>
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

export function VolumeSpread(props: { range: Range; estimated?: boolean | undefined }) {
  return props.range[0] === props.range[1] ? (
    <Litres l={props.range[0]} estimated={props.estimated} />
  ) : (
    <Volume
      range
      text={formatRange(formatCapacity(props.range[0]), formatCapacity(props.range[1]))}
      estimated={props.estimated}
    />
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
  // Convert the displayed one-decimal endpoints so the two ranges agree.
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
