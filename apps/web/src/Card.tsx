import type { ClaimSourceRef, PublicBuild, PublicClaim, PublicModel, SourceRef } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { applies, hasScopedClaims, paneList } from "./build-switch.ts";
import type { ChecklistRow, CreditedText } from "./card-facts.ts";
import { checklistRows, laptopFacts, specFacts } from "./card-facts.ts";
import { entryTokens, versionTokens } from "./directory.ts";
import type { BagLayout } from "./drawing-scale.ts";
import {
  bagLayout,
  DRAWING_ISO_GAP,
  DRAWING_PAIR_WIDTH,
  drawingBand,
  drawingViews,
  FRONT_ROOM,
  listingDrawHeight,
  listingViewBox,
  listingViewHeight,
  PAIR_ROOM,
  panelLayouts,
  stackedViews,
  stackRows,
  stripIsoHeight,
  tiltedLines,
  viewHang,
  viewMiddle,
  viewSize,
} from "./drawing-scale.ts";
import type { DrawingPanelSet } from "./drawing-sets.ts";
import { drawingPanels } from "./drawing-sets.ts";
import type { Drawing, DrawingSet } from "./drawings.ts";
import { shiftClass } from "./drawings.ts";
import { ESTIMATE, fabricGrade, formatCapacity, formatFabric, formatGrams, shownBase, shownFabrics } from "./format.ts";
import {
  bagFabricPath,
  CLASS_NAMES,
  cardKeys,
  externalHref,
  fabricNotePath,
  figuresText,
  formatCm,
  formatDate,
  formatPrice,
  groupSources,
  hostOf,
  madeInLinkName,
  makerLine,
  priceSourceLinkName,
  productLinkName,
  sourceCreditName,
  sourceLinkName,
  sourcePageNumbers,
  sourceVersion,
} from "./listing-view.ts";
import { curlyQuotes } from "./markdown.ts";
import {
  ByUnits,
  CompressesTo,
  ExpandsTo,
  Length,
  Litres,
  PerLitre,
  PerLitreRange,
  VolumeSpread,
  Weight,
} from "./measures.tsx";
import { photoClass, photoGroups, photoSizes } from "./photos.ts";
import { bagPath, versionId, versionPath } from "./routes.ts";
import {
  differenceFromGrams,
  differenceInGrams,
  formatCardWeight,
  formatInches,
  formatPounds,
  formatWeightDifference,
} from "./scripts/units.ts";
import type { BagRank, Range } from "./view.ts";
import {
  allVersions,
  buildStatus,
  litresOf,
  modelSummary,
  statusScope,
  valuesOf,
  versionName,
  volumeRange,
} from "./view.ts";

/**
 * One card per model, on the listing and on the bag's own page (v29's card anatomy, items 1 to 7): the header with the
 * price and maker link, the dimensioned drawing panel, the spec grid, "At a glance", For and Against, and
 * "Maker says" or "Features". A model with more than one build keeps one card with a build switch; the price, maker
 * link, spec grid and "At a glance" follow the chosen build. The build and bag-page view switches are styled by CSS
 * (`:has()`), so they work, keyboard and screen reader included, without any script; where `:has()` is missing every
 * build and view shows at once, which is complete too.
 */

/**
 * An outbound link: `https:` only, `rel="noopener"`, marked as external by CSS (the shared sheet marks every outbound
 * link; `.ext` adds the listing's link colour), with a name that stands alone. `cite` marks its text as a quoted
 * citation title (`data-cite`), which the copy-check leaves alone. `labelledBy` names it by the text of other
 * elements on the page (`aria-labelledby`) in place of `name`.
 */
export function ExtLink(props: {
  href: string;
  name?: string | undefined;
  numbered?: boolean;
  cite?: boolean;
  id?: string | undefined;
  labelledBy?: string | undefined;
  children: JSX.Element;
}) {
  return (
    <a
      class={props.numbered ? "ext pg" : "ext"}
      href={externalHref(props.href)}
      rel="noopener"
      id={props.id}
      aria-label={props.labelledBy === undefined ? props.name : undefined}
      aria-labelledby={props.labelledBy}
      data-cite={props.cite === true ? "" : undefined}
    >
      {props.children}
    </a>
  );
}

/**
 * A source's saved copy, as a second link right after the source's own: "(archived copy)". Nothing when the source
 * has none. Its accessible name is the source link's own after "archived copy", so two copies differ as their sources
 * do: given `name`, "archived copy of <name>" (`aria-label`); given `id` and `labelledBy`, the text of the elements
 * `labelledBy` lists (`aria-labelledby`), its own "archived copy" and the source link's, so a quoted citation title
 * never becomes the site's own words in an attribute the copy-voice check reads. The page never says why a copy is
 * there. The copy's link is never marked `data-cite`: "archived copy" is the site's words, and the check reads it.
 */
export function ArchivedCopy(
  props: { href: string | undefined } & ({ name: string } | { id: string; labelledBy: string }),
) {
  return (
    <Show when={props.href}>
      {(href) => (
        <>
          {" "}
          {/* The link's arrow is an inline block, which a line may break beside: only the `<wbr>` lets this one break. */}
          <span class="nb">
            (
            <ExtLink
              href={href()}
              name={"name" in props ? `archived copy of ${props.name}` : undefined}
              id={"id" in props ? props.id : undefined}
              labelledBy={"labelledBy" in props ? props.labelledBy : undefined}
            >
              archived <wbr />
              copy
            </ExtLink>
            )
          </span>
        </>
      )}
    </Show>
  );
}

/** Whether a card has several builds, or the panes each of those it is given shows in when that is not all of them. */
type Panes = boolean | readonly string[];

/** Each pane of a multi-build card is marked with its build's place in the switch, 1 first; a one-build card none. */
const pane = (multi: Panes, index: number): string | undefined =>
  multi ? (multi === true ? String(index + 1) : multi[index]) : undefined;

/** The saved copy of the page at `url`, from any citation of it in the line that has one: it follows the page's link. */
function archivedCopyOf(sources: readonly (SourceRef | ClaimSourceRef)[], url: string): string | undefined {
  return sources.find((source) => source.url === url && source.archived)?.archived;
}

/**
 * Every outbound link `BagCard` renders for `model`, as `ExtLink` writes it: each line's sources and their archived
 * copies, and each build's maker link and figure sources with theirs. It follows `BagCard`'s own conditions (a figure's
 * source shows only beside its figure); a test holds it to the rendered bag card.
 */
export function cardHrefs(model: PublicModel): string[] {
  const lines = [...model.claims.for, ...model.claims.against, ...model.claims.notes, ...model.makerSays];
  const hrefs = lines.flatMap((l) => l.sources.flatMap((s) => [s.url, archivedCopyOf(l.sources, s.url)]));
  if (model.pitch) hrefs.push(model.pitch.source.url, model.pitch.source.archived);
  for (const b of modelSummary(model).versions) {
    hrefs.push(b.productUrl ?? undefined, b.discontinued?.archived);
    const facts = specFacts(b);
    const shown = [b.weightSource, b.dimensionsMm && b.dimensionsSource, ...facts.opening.sources];
    const extras = [
      b.capacitySource,
      b.compressesTo?.source,
      b.expandsTo?.source,
      b.expandsTo?.size?.source,
      b.packedSize?.source,
      b.packedWeight?.source,
      b.shoulderStrap?.source,
      b.waistFit?.source,
      facts.laptopAccess?.source,
      facts.laptopFits?.source,
      ...facts.zips.map(({ source }) => source),
      facts.maxLoad?.source,
    ];
    for (const src of [...shown, b.laptopInches && b.laptopSource, b.madeIn?.source, b.priceSource, ...extras]) {
      if (src) hrefs.push(src.url, src.archived);
    }
    for (const { source } of checklistRows(b)) hrefs.push(source?.url, source?.archived);
  }
  for (const photo of model.photos ?? []) hrefs.push(photo.credit_url);
  return hrefs.filter((h): h is string => Boolean(h)).map(externalHref);
}

/** A line's cited pages by address. A page cited twice keeps the citation that names the version it covered. */
function citedPages<T extends SourceRef | ClaimSourceRef>(sources: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const source of sources) {
    const prev = map.get(source.url);
    if (!prev || ("version" in source && source.version !== null)) map.set(source.url, source);
  }
  return map;
}

/**
 * The version note a listing card's point ends with, in the bag page's words (" – first EDX"). A card names no source,
 * so the note speaks for the whole point: only a point whose every page covered another version has one.
 */
function pointVersion(claim: PublicClaim): string {
  const versions = [...citedPages(claim.sources).values()].map((source) => source.version);
  return versions.includes(null) ? "" : sourceVersion({ version: [...new Set(versions)].join(", ") });
}

/**
 * A line's sources, each publisher named once: a publisher cited for one page is the link, one cited for several is
 * followed by a numbered link to each. A claim's source that covered another version is followed by that version,
 * outside the link. `pages` numbers the card's pages whose publisher alone does not tell them apart.
 */
function Sources(props: {
  sources: readonly (SourceRef | ClaimSourceRef)[];
  subject: string;
  pages: ReadonlyMap<string, number>;
}) {
  const name = (publisher: string, url: string) => {
    const page = props.pages.get(url);
    const link = sourceLinkName({ name: publisher }, props.subject);
    return page === undefined ? link : `${link}, source ${page}`;
  };
  const copy = (url: string) => archivedCopyOf(props.sources, url);
  const version = (url: string) => {
    const source = citedPages(props.sources).get(url);
    return source && "version" in source ? sourceVersion(source) : "";
  };
  // A group's links read in the order of their numbers, whatever order this line cites the pages in.
  const groups = () =>
    groupSources(props.sources).map((group) => ({
      name: group.name,
      urls: group.urls.toSorted((a, b) => (props.pages.get(a) ?? 0) - (props.pages.get(b) ?? 0)),
    }));
  return (
    <For each={groups()}>
      {(group, i) => (
        <>
          {i() > 0 ? ", " : ""}
          <Show
            when={group.urls.length > 1}
            fallback={
              <>
                <ExtLink href={group.urls[0] as string} name={name(group.name, group.urls[0] as string)}>
                  {group.name}
                </ExtLink>
                <ArchivedCopy href={copy(group.urls[0] as string)} name={name(group.name, group.urls[0] as string)} />
                {version(group.urls[0] as string)}
              </>
            }
          >
            {group.name} ({group.urls.length} pages)
            <For each={group.urls}>
              {(url) => (
                <>
                  {" "}
                  <ExtLink href={url} name={name(group.name, url)} numbered>
                    {props.pages.get(url)}
                  </ExtLink>
                  <ArchivedCopy href={copy(url)} name={name(group.name, url)} />
                  {version(url)}
                </>
              )}
            </For>
          </Show>
        </>
      )}
    </For>
  );
}

/** Every point and maker line of a bag. A bag page has `#reviews` only when there is at least one. */
export const pointLines = (model: PublicModel) => [
  ...model.claims.for,
  ...model.claims.against,
  ...model.claims.notes,
  ...model.makerSays,
];

/** At most this many For and Against points show on a listing card; the rest sit on the bag's page. */
export const CARD_POINTS_CAP = 3;

function claimSection(claims: PublicClaim[], builds: readonly PublicBuild[], limit = Infinity) {
  const counts = builds.map(() => 0);
  const lines = claims.flatMap((claim) => {
    const bp = paneList(builds, (build, i) => {
      if (!applies(claim, build)) return false;
      const count = (counts[i] ?? 0) + 1;
      counts[i] = count;
      return count <= limit;
    });
    return bp === "" ? [] : [{ claim, bp }];
  });
  return { lines, counts, bp: paneList(builds, (_, i) => Boolean(counts[i])) };
}

/** A claim tag ending a point (`docs/writing.md`, "Claim tags"), set in italics as the fabric notes set theirs. */
const CLAIM_TAG = /(\((?:maker claim|retailer|reviewer|owner report|my calculation|my view)\))$/;

function ClaimText(props: { text: string }) {
  const [words, tag] = curlyQuotes(props.text).split(CLAIM_TAG);
  return (
    <>
      {words}
      <Show when={tag}>
        <em>{tag}</em>
      </Show>
    </>
  );
}

function Claims(props: {
  claims: ReturnType<typeof claimSection>["lines"];
  subject: string;
  pages: ReadonlyMap<string, number>;
  sources: boolean;
}) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4).
    <ul class="claims" role="list">
      <For each={props.claims}>
        {({ claim, bp }) => (
          <li data-bp={bp}>
            <ClaimText text={claim.text} />
            <Show when={props.sources} fallback={pointVersion(claim)}>
              <span class="sup">
                <Sources sources={claim.sources} subject={props.subject} pages={props.pages} />
              </span>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/**
 * Which of a bag page's front and side views is drawn largest: the page's largest element on a phone (LCP), so it is
 * the one fetched first; the front on a tie.
 */
export function largestView(drawing: DrawingSet): "front" | "side" {
  const area = (view: Drawing): number => {
    const { width, height } = viewSize(view, bagLayout(drawing, true).height);
    return width * height;
  };
  return drawing.side && area(drawing.side) > area(drawing.front) ? "side" : "front";
}

/**
 * A drawing as an `<img>`, every view's body drawn the same height (`viewSize`). It loads lazily unless `eager` is
 * given: a bag page's front and side views open its card, so both load at once, the largest ("first") at high priority
 * and decoded with the page.
 */
function View(props: {
  drawing: Drawing;
  heightPx: number;
  alt: string;
  eager?: "first" | "next" | undefined;
  caption: string;
}) {
  const image = (
    <img
      src={props.drawing.src}
      width={viewSize(props.drawing, props.heightPx).width}
      height={viewSize(props.drawing, props.heightPx).height}
      alt={props.alt}
      loading={props.eager ? undefined : "lazy"}
      fetchpriority={props.eager === "first" ? "high" : undefined}
      decoding={props.eager === "first" ? undefined : "async"}
    />
  );
  return props.alt ? (
    <a href={props.drawing.src} data-viewer="" data-caption={props.caption}>
      {image}
    </a>
  ) : (
    image
  );
}

/** A dimension's imperial text: the maker's own inches as printed, or ours to one decimal (docs/units.md). */
function inchesOf(build: PublicBuild, dim: "height" | "width" | "depth"): string | undefined {
  const inches = build.dimensionsInches;
  return inches ? formatInches(inches[dim], inches.converted) : undefined;
}

/** A dimension's value for each build that has one, one label when every build agrees. */
function DimLabel(props: {
  builds: readonly PublicBuild[];
  multi: Panes;
  dim: "height" | "width" | "depth";
  line?: BodyLine | undefined;
}) {
  // One label only when every build reads the same in both unit systems: the centimetres as shown (a size converted
  // from inches is rounded to the centimetre, so equal millimetres can read differently) and the inches.
  const values = props.builds.map(
    (b) =>
      `${b.dimensionsMm ? formatCm(b.dimensionsMm[props.dim], b.converted.dimensions) : undefined} ${inchesOf(b, props.dim)}`,
  );
  const same = values.every((v) => v === values[0]);
  return (
    <For each={same ? props.builds.slice(0, 1) : props.builds}>
      {(build, i) => (
        <Show when={build.dimensionsMm}>
          {(dims) => {
            const length = (
              <>
                <Length
                  mm={dims()[props.dim]}
                  converted={build.converted.dimensions}
                  imperial={inchesOf(build, props.dim)}
                />
                {props.dim === "depth" ? " deep" : undefined}
              </>
            );
            return same && !props.line ? (
              length
            ) : (
              <span data-bp={same ? undefined : pane(props.multi, i())}>
                <LineStrut line={props.line} mm={dims()[props.dim]} />
                {length}
              </span>
            );
          }}
        </Show>
      )}
    </For>
  );
}

/** A width or depth line's geometry: the height line's scale, and how far right of the view's middle the body's is. */
interface BodyLine {
  pxPerMm: number;
  shiftPx: number;
}

function bodyLine(drawing: Drawing, heightPx: number, heightMm: number | undefined): BodyLine | undefined {
  if (!heightMm) return undefined;
  return {
    pxPerMm: heightPx / heightMm,
    shiftPx: viewMiddle(drawing, heightPx) - viewSize(drawing, heightPx).width / 2,
  };
}

/** Room under a drawing whose ink ends above the lowest in its row (`viewHang`), so the row's bodies share one line. */
function HangRoom(props: { px: number; cls?: string }) {
  return (
    <Show when={props.px > 0}>
      <svg class={props.cls} width="1" height={props.px} aria-hidden="true" />
    </Show>
  );
}

/** Where a row of stacked views stands (`stackRows`). */
type Place = ReturnType<typeof stackRows>[number];

/**
 * The width beside a row that moves it to its place: before its views to move them right, after them to move them left.
 * After a view `alone` in a row under two, it also takes up the gap that row has no second view to fill.
 */
function Pad(props: { place: Place | undefined; side: 1 | -1; low?: boolean; alone?: boolean }) {
  const width = () => Math.max(0, (props.place?.pad ?? 0) * props.side);
  return (
    <Show when={width() > 0 || (props.alone && props.place)}>
      <svg
        class={`pad${props.side < 0 ? " after" : ""}${props.low ? " low" : ""}${props.alone ? " alone" : ""}`}
        width={width()}
        height="1"
        aria-hidden="true"
      />
    </Show>
  );
}

/** A view's name, under its body's middle as its width line is. */
function ViewLabel(props: { line?: BodyLine | undefined; children: JSX.Element }) {
  return (
    <span class="vlab" aria-hidden="true">
      <LineSpacer line={props.line} side={1} />
      {props.children}
      <LineSpacer line={props.line} side={-1} />
    </span>
  );
}

/** The line itself, as long as the size it states (the CSP allows no inline style). */
function LineStrut(props: { line: BodyLine | undefined; mm: number }) {
  return <Show when={props.line}>{(line) => <svg width={Math.round(props.mm * line().pxPerMm * 10) / 10} />}</Show>;
}

/** The line and its label are centred together, so a spacer on one side moves them by half its width. */
function LineSpacer(props: { line: BodyLine | undefined; side: 1 | -1 }) {
  const width = () => Math.round((props.line?.shiftPx ?? 0) * 2 * props.side);
  return (
    <Show when={width() > 0}>
      <svg width={width()} />
    </Show>
  );
}

/**
 * A rule's label, laid over a hidden strut `strutPx` long when one is given (the height rule), else on its own. The
 * strut sets the line's length (the CSP allows no inline style), so a front view drawn taller by its body correction
 * does not stretch the published height's line.
 */
function RuleBody(props: { strutPx: number | undefined; children: JSX.Element }) {
  return (
    <Show when={props.strutPx} fallback={props.children}>
      {(px) => (
        <span>
          <span>{props.children}</span>
          <svg height={px()} aria-hidden="true" />
        </span>
      )}
    </Show>
  );
}

/**
 * One dimension's rule on the drawing (`dh` the height beside the front view, `dw` a width or depth below a view),
 * hidden from screen readers: read between the images it is a loose number, and the spec grid's H × W × D says it.
 * When every build has a size, one rule whose label follows the build switch (`DimLabel`); when only some do, a rule
 * per build that has one, marked with its pane (`data-bp`), so a chosen build without a size shows no rule at all.
 * `strutPx` gives a height rule its length (`RuleBody`), `hang` and `lead` how far it stands above its view's foot and
 * left of its view, and `line` a width or depth rule its length and place.
 */
function DimRule(props: {
  builds: readonly PublicBuild[];
  multi: Panes;
  dim: "height" | "width" | "depth";
  kind: "dh" | "dw";
  line?: BodyLine | undefined;
  strutPx?: number;
  hang?: number;
  lead?: number | undefined;
}) {
  const cls = () => `dim ${props.kind}`;
  const Offset = () => (
    <Show when={props.hang || props.lead}>
      <svg width={props.lead ?? 0} height={props.hang ?? 0} />
    </Show>
  );
  return (
    <Show
      when={props.builds.every((b) => b.dimensionsMm !== null)}
      fallback={
        <For each={props.builds}>
          {(build, i) => (
            <Show when={build.dimensionsMm}>
              <span class={cls()} data-bp={pane(props.multi, i())} aria-hidden="true">
                <RuleBody strutPx={props.strutPx}>
                  <LineSpacer line={props.line} side={1} />
                  <DimLabel builds={[build]} multi={false} dim={props.dim} line={props.line} />
                  <LineSpacer line={props.line} side={-1} />
                </RuleBody>
                <Offset />
              </span>
            </Show>
          )}
        </For>
      }
    >
      <span class={cls()} aria-hidden="true">
        <RuleBody strutPx={props.strutPx}>
          <LineSpacer line={props.line} side={1} />
          <DimLabel builds={props.builds} multi={props.multi} dim={props.dim} line={props.line} />
          <LineSpacer line={props.line} side={-1} />
        </RuleBody>
        <Offset />
      </span>
    </Show>
  );
}

/**
 * A tilted view's image (`children`), the room its lines need beside and below it, and the lines (`tiltedLines`): each a
 * width line's rule, turned about its middle, which a strut from the panel's top left puts in place.
 */
function TiltedView(props: {
  builds: readonly PublicBuild[];
  multi: Panes;
  drawing: Drawing;
  heightPx: number;
  children: JSX.Element;
}) {
  const lines = tiltedLines(props.drawing, props.heightPx);
  const heightMm = props.builds.find((build) => build.dimensionsMm)?.dimensionsMm?.height;
  const tenth = (px: number) => Math.round(px * 10) / 10;
  return (
    <Show when={lines}>
      {(found) => (
        <div class="tilted">
          <svg width={found().room.left} height="1" aria-hidden="true" />
          <div class="im">{props.children}</div>
          <svg
            width={found().room.right}
            height={viewSize(props.drawing, props.heightPx).height + found().room.bottom}
            aria-hidden="true"
          />
          <For each={["width", "height"] as const}>
            {(dim) => (
              <span class="tilt-line" aria-hidden="true">
                <svg width={tenth(found().room.left + found()[dim].x)} height={tenth(found()[dim].y)} />
                <span class={shiftClass(found()[dim].turn)}>
                  <DimRule
                    builds={props.builds}
                    multi={props.multi}
                    dim={dim}
                    kind="dw"
                    line={heightMm ? { pxPerMm: props.heightPx / heightMm, shiftPx: 0 } : undefined}
                  />
                </span>
              </span>
            )}
          </For>
        </div>
      )}
    </Show>
  );
}

/** What a panel's drawing is, in three words, or whose it is when the bag has several sets. */
const sketchCaption = (drawing: DrawingSet | undefined, dims: boolean, name = "Sketch"): string =>
  drawing ? (dims ? `${name} · to scale` : name) : "Drawing to follow";

const VIEW_NAMES: Readonly<Record<string, string>> = { front: "Front", side: "Side", back: "Back", iso: "¾" };

/** A listing view's image and the space that keeps its place before it loads. */
function ListingImage(props: { set: DrawingSet | undefined; view: string; drawing: Drawing; heightPx: number }) {
  const size = listingViewBox(props.set, props.view, props.drawing, props.heightPx);
  return (
    <>
      <svg class={props.view === "iso" ? "drawing-space on-wide" : "drawing-space"} {...size} aria-hidden="true" />
      <Show when={props.view === "iso" && props.set}>
        {(set) => (
          <svg
            class="drawing-space on-strip"
            {...viewSize(props.drawing, stripIsoHeight(set(), props.heightPx))}
            aria-hidden="true"
          />
        )}
      </Show>
      <View
        drawing={props.drawing}
        heightPx={listingViewHeight(props.set, props.view, props.heightPx)}
        alt=""
        caption={VIEW_NAMES[props.view] ?? props.view}
      />
    </>
  );
}

function DrawingPanel(props: {
  model: PublicModel;
  builds: readonly PublicBuild[];
  multi: Panes;
  drawing: DrawingSet | undefined;
  /** One of a bag's several sets, which its captions name; `later` when it is not the one the page opens on. */
  panel?: DrawingPanelSet | undefined;
  /** The panel's, where it is not its set's own (`panelLayouts`). */
  layout?: BagLayout | undefined;
  later?: boolean;
  /** The panes the switch shows it in; both sizes of an expanding bag always show. */
  shownFor?: string | undefined;
  /** The listing's type-and-band scale; a bag page, which shows one bag, has none. */
  pxPerMm: number | undefined;
}) {
  const first = props.builds[0] as PublicBuild;
  // Within each listing band, published heights remain comparable across bags.
  const bag = props.pxPerMm === undefined;
  const dims = first.dimensionsMm !== null;
  const layout = props.layout ?? bagLayout(props.drawing, dims);
  const named = props.panel ? `${props.panel.name} · ` : "";
  const subject = props.panel ? `${props.model.name}, ${props.panel.name}` : props.model.name;
  const heightPx = bag
    ? layout.height
    : listingDrawHeight(props.drawing, first.dimensionsMm?.height ?? 0, props.pxPerMm ?? 0);
  const eager = (drawing: DrawingSet, view: "front" | "side") =>
    bag && !props.later ? (largestView(drawing) === view ? "first" : "next") : undefined;
  const line = (drawing: Drawing) => bodyLine(drawing, heightPx, first.dimensionsMm?.height);
  if (!bag) return <ListingDrawingPanel {...props} heightPx={heightPx} />;
  /** What a view's ink ends above the lowest in its row: the front's row, or the back's. */
  const room = (view: "front" | "side" | "back", drawing: Drawing) => {
    const { front, side, back } = props.drawing ?? {};
    const row =
      view === "front" || (view === "side" && !layout.wide)
        ? [front, !layout.wide && side]
        : [layout.wide && side, back];
    return Math.max(...row.map((d) => (d ? viewHang(d, heightPx) : 0))) - viewHang(drawing, heightPx);
  };
  /** A back that starts a row of its own stands under the front. */
  const places = (): { front?: Place | undefined; back?: Place | undefined } => {
    const { front, side, back, iso } = props.drawing ?? {};
    if (!front || front.tilt) return {};
    // The gap between a row's views is the same in both rows, so it changes neither's place.
    const row = (drawing: Drawing, beside: number) => ({
      left: viewMiddle(drawing, heightPx),
      width: viewSize(drawing, heightPx).width + (layout.wide ? 0 : beside),
    });
    const under = back && !back.tilt && !(layout.wide && side) ? back : undefined;
    const [frontPlace, backPlace] = stackRows(
      [
        row(front, side ? viewSize(side, heightPx).width : 0),
        ...(under ? [row(under, iso ? viewSize(iso, layout.isoHeight).width : 0)] : []),
      ],
      // A desktop page's room, both rows showing at once; a phone shows one at a time and shrinks the pad to fit (card.css).
      DRAWING_PAIR_WIDTH,
      layout.wide,
      layout.wide ? FRONT_ROOM : PAIR_ROOM,
    );
    return { front: frontPlace, back: backPlace };
  };
  /** The front or back view with its height and width lines. */
  const measuredView = (set: DrawingSet, view: "front" | "back", drawing: Drawing) => {
    const image = () => (
      <View
        drawing={drawing}
        caption={named + VIEW_NAMES[view]}
        heightPx={heightPx}
        alt={`Line-art sketch of the ${subject}, ${view} view`}
        eager={view === "front" ? eager(set, view) : undefined}
      />
    );
    return drawing.tilt ? (
      <TiltedView builds={props.builds} multi={props.multi} drawing={drawing} heightPx={heightPx}>
        {image()}
      </TiltedView>
    ) : (
      <>
        <div class="im">
          <DimRule
            builds={props.builds}
            multi={props.multi}
            dim="height"
            kind="dh"
            strutPx={heightPx}
            hang={viewHang(drawing, heightPx)}
            lead={places()[view]?.line}
          />
          {image()}
        </div>
        <HangRoom px={room(view, drawing)} />
        <DimRule builds={props.builds} multi={props.multi} dim="width" kind="dw" line={line(drawing)} />
      </>
    );
  };
  const backView = (drawing: DrawingSet, back: Drawing) => (
    <>
      <Pad place={places().back} side={1} low={layout.wide} />
      <div class="vw">
        {measuredView(drawing, "back", back)}
        <ViewLabel line={back.tilt ? undefined : line(back)}>Back</ViewLabel>
      </div>
    </>
  );
  // A wide bag's back joins its side, so its second row is the ¾ alone (D395).
  const rowBack = layout.wide ? undefined : props.drawing?.back;
  const iso = props.drawing?.iso;
  const second = rowBack ? (iso ? "Back & ¾ views" : "Back view") : iso && "¾ view";
  const extras = props.drawing?.open ?? (props.drawing?.packed ? [{ ...props.drawing.packed, label: "Packed" }] : []);
  const strip = !!props.model.photos?.length || props.panel !== undefined;
  const panel = `draw${layout.wide ? " wide-bag" : ""}${strip ? "" : " solo"}`;
  const views = (
    <figure class={extras.length && !strip ? undefined : panel} data-bp={props.shownFor}>
      <Show when={props.drawing} fallback={<p class="no-draw">No drawing yet.</p>}>
        {(drawing) => (
          <>
            <div class="dviews v-fs">
              <Pad place={places().front} side={1} />
              <div class="vw">
                {measuredView(drawing(), "front", drawing().front)}
                <ViewLabel line={drawing().front.tilt ? undefined : line(drawing().front)}>Front</ViewLabel>
              </div>
              <Show when={drawing().side}>
                {(side) => (
                  <div class="vw">
                    <View
                      drawing={side()}
                      caption={`${named}Side`}
                      heightPx={heightPx}
                      alt={bag ? `Line-art sketch of the ${subject}, side view` : ""}
                      eager={eager(drawing(), "side")}
                    />
                    <HangRoom px={room("side", side())} />
                    <DimRule builds={props.builds} multi={props.multi} dim="depth" kind="dw" line={line(side())} />
                    <ViewLabel line={line(side())}>Side</ViewLabel>
                  </div>
                )}
              </Show>
              <Pad place={places().front} side={-1} />
              <Show when={layout.wide && drawing().back}>
                {(back) => (
                  <>
                    {backView(drawing(), back())}
                    <Pad place={places().back} side={-1} low />
                  </>
                )}
              </Show>
            </div>
            <Show when={second}>
              <div class="dviews v-bi">
                <Show when={rowBack}>{(back) => backView(drawing(), back())}</Show>
                <Show when={iso}>
                  {(iso) => (
                    <div class="vw">
                      <View
                        drawing={iso()}
                        caption={`${named}¾`}
                        heightPx={layout.isoHeight}
                        alt={`Line-art sketch of the ${subject}, three-quarter view`}
                      />
                      <ViewLabel>¾</ViewLabel>
                    </div>
                  )}
                </Show>
                <Show when={rowBack}>
                  <Pad place={places().back} side={-1} alone={!iso} />
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>
      <figcaption class="fig-cap">
        {/* What the drawing is, in three words; the fabric is in the Fabric tile, once. */}
        <span>{sketchCaption(props.drawing, dims, props.panel?.name)}</span>
        <Show when={second}>
          <label class="pill vsw" title={second}>
            <input type="checkbox" />
            <span class="sr-only">
              {second} of the {subject}
            </span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <path d="M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4" />
            </svg>
          </label>
        </Show>
      </figcaption>
    </figure>
  );
  if (!extras.length) return views;
  // Drawn to fit its own box: the stated size is of the closed bag, so an open or packed view has no scale to share.
  const figures = extras.map((extra) => (
    <figure class={strip ? "unscaled-panel" : undefined} data-bp={props.shownFor}>
      <div class="vw">
        <View
          drawing={extra}
          heightPx={Math.min(240, Math.floor((240 * (extra.framed ?? extra).height) / (extra.framed ?? extra).width))}
          alt={`Line-art sketch of the ${subject}, ${props.drawing?.packed ? "packed view" : extra.label}`}
          caption={named + extra.label}
        />
      </div>
      <figcaption class="fig-cap">
        <span>{named + extra.label}</span>
      </figcaption>
    </figure>
  ));
  return strip ? (
    <>
      {views}
      {figures}
    </>
  ) : (
    <div class={`${panel} unscaled-panel`}>
      {views}
      {figures}
    </div>
  );
}

/**
 * The note on a shown figure no check covers: it is marked unverified, in words, not colour alone.
 */
export function Unverified(props: { when: boolean }) {
  return (
    <Show when={props.when}>
      {" "}
      <span class="unv">unverified</span>
    </Show>
  );
}

/**
 * A figure's own source under its value: "per Aer ↗", named with what it sources and when it was checked; "unverified"
 * when no check covers the figure. `second` is another page of the same maker with the same words, linked without the
 * maker's name again.
 */
function Per(props: {
  source: PublicBuild["weightSource"];
  second?: PublicBuild["weightSource"] | undefined;
  what: string;
  build: string;
  credit: boolean;
}) {
  return (
    <Show when={props.source} fallback={<Unverified when />}>
      {(src) => (
        <Show when={props.credit}>
          {" "}
          <span class="sub">
            per{" "}
            <ExtLink href={src().url} name={sourceCreditName(src(), props.what, props.build)}>
              {src().name}
            </ExtLink>
            <ArchivedCopy href={src().archived} name={sourceCreditName(src(), props.what, props.build)} />
            <Show when={props.second}>
              {(second) => (
                <>
                  {" ("}
                  <ExtLink
                    href={second().url}
                    name={`second page of ${sourceCreditName(second(), props.what, props.build)}`}
                  >
                    second page
                  </ExtLink>
                  )
                  <ArchivedCopy
                    href={second().archived}
                    name={`second page of ${sourceCreditName(second(), props.what, props.build)}`}
                  />
                </>
              )}
            </Show>
          </span>
        </Show>
      )}
    </Show>
  );
}

/** A cell's value of one or more entries: on a bag page (`credit`) each on its own line with its sources, else in a row. */
function Entries(props: { entries: readonly CreditedText[]; build: string; credit: boolean }) {
  // A source credit is a block, so on a bag page it has already ended the line before.
  const between = props.credit ? " " : " · ";
  return (
    <dd>
      <For each={props.entries}>
        {(entry, i) => (
          <>
            {i() > 0 ? between : ""}
            {entry.text}
            <For each={entry.credits}>
              {({ source, what }) => <Per source={source} what={what} build={props.build} credit={props.credit} />}
            </For>
          </>
        )}
      </For>
    </dd>
  );
}

function Checklist(props: { rows: readonly ChecklistRow[]; subject: string; bag: boolean }) {
  return (
    <dl class="specs card-checklist">
      <For each={props.rows}>
        {(row) => (
          <div>
            <dt>{row.label}</dt>
            <dd>
              <Show when={row.absent} fallback={row.text}>
                <span aria-hidden="true">✕</span>
                <span class="sr-only">{row.text}</span>
              </Show>
              <Show when={row.source} fallback={<span class="sub"> our assessment</span>}>
                {(source) => (
                  <Per source={source()} what={row.label.toLowerCase()} build={props.subject} credit={props.bag} />
                )}
              </Show>
            </dd>
          </div>
        )}
      </For>
    </dl>
  );
}

/** Whose figure a converted weight was worked out from: the maker's, or the review's or shop's its source line names. */
const whose = (weight: Pick<PublicBuild, "weightFrom">) => (weight.weightFrom ? "source’s" : "maker’s");

function WeightConversion(props: { build: PublicBuild }) {
  return (
    <>
      <Show when={props.build.converted.weight}>
        {" "}
        <span class="sub u-m">{`converted from the ${whose(props.build)} pounds`}</span>
      </Show>
      <Show when={props.build.imperialWeight.converted}>
        {" "}
        <span class="sub u-i">{`converted from the ${whose(props.build)} grams`}</span>
      </Show>
    </>
  );
}

function LengthRange(props: { label: string; range: NonNullable<PublicBuild["waistFit"]>; build: string }) {
  return (
    <div>
      <dt>{props.label}</dt>
      <dd>
        <ByUnits
          metric={`${props.range.minMm / 10}–${formatCm(props.range.maxMm, false)}`}
          imperial={`${props.range.minInches}–${formatInches(props.range.maxInches, false)}`}
        />
        <Per source={props.range.source} what={props.label.toLowerCase()} build={props.build} credit />
      </dd>
    </div>
  );
}

/**
 * One build's spec grid. On a bag page (`bag`), a build that lists no style names its fabric class instead, and
 * `perLitre`, the range across the model's builds, follows the build's own grams per litre.
 */
function Specs(props: { build: PublicBuild; subject: string; bag: boolean; perLitre: Range | undefined }) {
  const b = props.build;
  const facts = specFacts(b);
  const [credit, other] = facts.opening.sources;
  const secondPage = b.opening === b.card?.opens?.words && credit?.name === other?.name ? other : undefined;
  const laptops = laptopFacts(b);
  const access = facts.laptopAccess;
  if (access) laptops.push({ text: access.text, credits: [{ source: access.source, what: "laptop access" }] });
  const zips = facts.zips.map(({ words, source }) => ({ text: words, credits: [{ source, what: "zips" }] }));
  const styles = shownFabrics(b);
  const grades = props.bag && styles.length === 0 ? [formatFabric(b.fabric)] : styles;
  const base = props.bag ? shownBase(b) : undefined;
  // Only a bag page links a fabric by its family: the lists keep to their size limits.
  const notePath = (style: string) => (props.bag ? bagFabricPath(style, b) : fabricNotePath(style));
  return (
    <dl class="specs">
      <div>
        <dt>Volume</dt>
        <dd>
          {b.capacityLitres === null ? "Not stated" : <Litres l={b.capacityLitres} estimated={b.capacityEstimated} />}
          {b.capacityEstimated && props.bag && <span class="sub"> {ESTIMATE.source}</span>}
          <Show when={b.capacitySource}>
            {(source) => <Per source={source()} what="volume" build={props.subject} credit={props.bag} />}
          </Show>
          <Show when={b.compressesTo}>
            {(smaller) => (
              <>
                <CompressesTo l={smaller().litres} />
                <Per source={smaller().source} what="compressed volume" build={props.subject} credit={props.bag} />
              </>
            )}
          </Show>
          <Show when={b.expandsTo}>
            {(larger) => (
              <>
                <ExpandsTo l={larger().litres} />
                <Per source={larger().source} what="expanded volume" build={props.subject} credit={props.bag} />
              </>
            )}
          </Show>
        </dd>
      </div>
      <div>
        <dt>Weight</dt>
        <dd>
          <Weight g={b.weightGrams} imperial={formatCardWeight(b.imperialWeight)} />
          <Per source={b.weightSource} what="weight" build={props.subject} credit={props.bag} />
          {/* Rule 2: a figure we worked out is marked converted in the unit system that shows it. The note follows the
              source line, so the two never read as "the maker's pounds per <source>" (copy-check, idiom-maker-inches). */}
          <WeightConversion build={b} />
        </dd>
      </div>
      {b.gramsPerLitre !== null && (
        <div>
          <dt>
            <span class="u-m">Grams / litre</span>
            <span class="u-i">Litres / pound</span>
          </dt>
          <dd>
            <PerLitre v={b.gramsPerLitre} />
            <Show when={props.perLitre}>
              {(range) => (
                <>
                  {" "}
                  <span class="sub">
                    <PerLitreRange range={range()} /> across its versions
                  </span>
                </>
              )}
            </Show>
          </dd>
        </div>
      )}
      <Show when={b.dimensionsMm}>
        {(d) => (
          <div>
            <dt>H × W × D</dt>
            <dd>
              <span class="nb">
                <Length mm={d().height} converted={b.converted.dimensions} imperial={inchesOf(b, "height")} /> ×
              </span>{" "}
              <span class="nb">
                <Length mm={d().width} converted={b.converted.dimensions} imperial={inchesOf(b, "width")} /> ×
              </span>{" "}
              <Length mm={d().depth} converted={b.converted.dimensions} imperial={inchesOf(b, "depth")} />
              <Per source={b.dimensionsSource} what="size" build={props.subject} credit={props.bag} />
              <Show when={b.converted.dimensions}>
                {" "}
                <span class="sub u-m">converted from the maker’s inches</span>
              </Show>
              <Show when={b.dimensionsInches?.converted}>
                {" "}
                <span class="sub u-i">converted from the maker’s centimetres</span>
              </Show>
            </dd>
          </div>
        )}
      </Show>
      <Show when={props.bag && b.expandsTo?.size}>
        {(size) => (
          <div class="wide">
            <dt>H × W × D at {formatCapacity(b.expandsTo?.litres ?? 0)}</dt>
            <dd>
              <ByUnits
                metric={`${size().mm.height / 10} × ${size().mm.width / 10} × ${formatCm(size().mm.depth, false)}`}
                imperial={`${size().inches.height} × ${size().inches.width} × ${formatInches(size().inches.depth, false)}`}
              />
              <Per source={size().source} what="expanded size" build={props.subject} credit />
              <Show when={size().inches.converted}>
                {" "}
                <span class="sub u-i">converted from the maker’s centimetres</span>
              </Show>
            </dd>
          </div>
        )}
      </Show>
      <Show when={props.bag && b.packedSize}>
        {(size) => (
          <div class="wide">
            <dt>Packed, H × W × D</dt>
            <dd>
              <ByUnits
                metric={`${size().mm.height / 10} × ${size().mm.width / 10} × ${formatCm(size().mm.depth, false)}`}
                imperial={`${size().inches.height} × ${size().inches.width} × ${formatInches(size().inches.depth, false)}`}
              />
              <Per source={size().source} what="packed size" build={props.subject} credit />
            </dd>
          </div>
        )}
      </Show>
      <Show when={props.bag && b.packedWeight}>
        {(weight) => (
          <div class="wide">
            <dt>Packed weight</dt>
            <dd>
              <ByUnits
                metric={`${formatGrams(weight().grams)} with the cord`}
                imperial={`${formatPounds({ ...weight(), asPrinted: null })} with the cord`}
              />
              <Per source={weight().source} what="packed weight" build={props.subject} credit />{" "}
              <span class="sub u-i">converted from the maker’s grams</span>
            </dd>
          </div>
        )}
      </Show>
      <Show when={props.bag && b.shoulderStrap}>
        {(strap) => <LengthRange label="Shoulder strap" range={strap()} build={props.subject} />}
      </Show>
      <Show when={props.bag && b.waistFit}>
        {(waist) => <LengthRange label="Waist" range={waist()} build={props.subject} />}
      </Show>
      {/* The fabric, named once on the card: the build's exact fabric and grade, each linked to its fabric note. The
          maker's own wording stays in the data; the fabric notes say who makes what. */}
      <Show when={grades.length > 0}>
        <div class="w2">
          <dt>Fabric</dt>
          <dd>
            <For each={grades}>
              {(grade, i) => (
                <>
                  {i() > 0 ? " · " : ""}
                  <Show when={notePath(grade)} fallback={grade}>
                    {(href) => <a href={href()}>{grade}</a>}
                  </Show>
                </>
              )}
            </For>
            <Show when={base}>
              {(style) => (
                <>
                  {" · "}
                  <Show when={notePath(style())} fallback={style()}>
                    {(href) => <a href={href()}>{style()}</a>}
                  </Show>
                  {" base"}
                </>
              )}
            </Show>
          </dd>
        </div>
      </Show>
      <Show when={facts.opening.text}>
        {(opening) => (
          <div class="w2">
            <dt>Opening</dt>
            <Show
              when={facts.opening.apart}
              fallback={
                <dd>
                  {opening()}
                  <Show
                    when={facts.opening.sources.length > 0}
                    fallback={facts.opening.ours ? <span class="sub"> our assessment</span> : <Unverified when />}
                  >
                    <For each={secondPage ? facts.opening.sources.slice(0, 1) : facts.opening.sources}>
                      {(source) => (
                        <Per
                          source={source}
                          second={secondPage}
                          what="opening"
                          build={props.subject}
                          credit={props.bag}
                        />
                      )}
                    </For>
                  </Show>
                </dd>
              }
            >
              {(entries) => <Entries entries={entries()} build={props.subject} credit={props.bag} />}
            </Show>
          </div>
        )}
      </Show>
      <Show when={laptops.length > 0}>
        <div>
          <dt>Laptop</dt>
          <Entries entries={laptops} build={props.subject} credit={props.bag} />
        </div>
      </Show>
      <Show when={zips.length > 0}>
        <div class="wide">
          <dt>Zips</dt>
          <Entries entries={zips} build={props.subject} credit={props.bag} />
        </div>
      </Show>
      <Show when={facts.maxLoad}>
        {(limit) => (
          <div>
            <dt>Maker’s maximum load</dt>
            <dd>
              <ByUnits
                metric={limit().value.metricAsPrinted ?? formatGrams(limit().value.grams)}
                imperial={
                  limit().value.imperialAsPrinted ??
                  formatPounds({ pounds: limit().value.pounds, asPrinted: null, converted: true })
                }
              />
              <Per source={limit().source} what="maximum load" build={props.subject} credit={props.bag} />
              <Show when={limit().value.converted === "grams"}>
                {" "}
                <span class="sub u-m">converted from the maker’s pounds</span>
              </Show>
              <Show when={limit().value.converted === "pounds"}>
                {" "}
                <span class="sub u-i">converted from the maker’s grams</span>
              </Show>
            </dd>
          </div>
        )}
      </Show>
      <Show when={b.madeIn}>
        {(made) => (
          <div>
            <dt>Made in</dt>
            <dd>
              {made().country}
              <Show when={props.bag}>
                {" "}
                <span class="sub">
                  per{" "}
                  <ExtLink href={made().source.url} name={madeInLinkName(made(), props.subject)}>
                    {made().source.name}
                  </ExtLink>
                  <ArchivedCopy href={made().source.archived} name={madeInLinkName(made(), props.subject)} />
                </span>
              </Show>
            </dd>
          </div>
        )}
      </Show>
      <Show when={b.priceSource}>
        {(src) => (
          <div class="wide">
            <Show
              when={props.bag}
              fallback={
                <>
                  <dt>Price checked</dt>
                  <dd>{formatDate(src().checked)}</dd>
                </>
              }
            >
              <dt>Source</dt>
              <dd>
                <ExtLink href={src().url} name={priceSourceLinkName(src().url, props.subject)}>
                  {hostOf(src().url)}
                </ExtLink>
                <ArchivedCopy href={src().archived} name={priceSourceLinkName(src().url, props.subject)} />{" "}
                <span class="sub-i">
                  · price checked <span class="nb">{formatDate(src().checked)}</span>
                </span>
                <Show when={b.listPrice?.rate}>
                  {(rate) => (
                    <span class="sub">
                      USD estimate at the <span class="nb">{formatDate(rate().date)}</span> rate
                    </span>
                  )}
                </Show>
              </dd>
            </Show>
          </div>
        )}
      </Show>
    </dl>
  );
}

/**
 * Whether two builds of the same grams read differently in imperial: different pounds, or both makers' ounces printed
 * and different (28.6 oz and 28.7 oz are both 1.79 lb). Ounces beside the same pounds on one build only are not.
 */
function imperialApart(a: PublicBuild["imperialWeight"], b: PublicBuild["imperialWeight"]): boolean {
  if (formatPounds(a) !== formatPounds(b)) return true;
  return a.asPrinted !== null && b.asPrinted !== null && formatCardWeight(a) !== formatCardWeight(b);
}

function Glance(props: { build: PublicBuild; rank?: BagRank | undefined }) {
  const b = props.build;
  return (
    <div class="ataglance">
      <h4>At a glance</h4>
      <p class="gl-line">
        <Show when={volumeRange([b])}>
          {(range) => (
            <>
              <VolumeSpread range={range()} estimated={b.capacityEstimated} /> ·{" "}
            </>
          )}
        </Show>
        <Weight repeat g={b.weightGrams} imperial={formatCardWeight(b.imperialWeight)} />
        <Unverified when={b.weightSource === null} />
        {b.gramsPerLitre !== null && (
          <>
            {" "}
            · <PerLitre v={b.gramsPerLitre} />
          </>
        )}
        <Show when={b.listPrice}>
          {(price) => (
            <>
              {" "}
              · <span class="nb">{formatPrice(price())}</span>
              <Unverified when={b.priceSource === null} />
            </>
          )}
        </Show>
      </p>
      <Show when={props.rank}>
        {(rank) => (
          <p class="gl-rank">
            {rank().line}
            <Show when={rank().decidingGrams !== undefined}>
              {" "}
              <span class="u-i">({formatGrams(b.weightGrams)} each)</span>
            </Show>
          </p>
        )}
      </Show>
      <Show when={b.otherBuilds.length > 0}>
        <p class="gl-k">
          {b.otherBuilds.some((other) => other.comparisonOnly)
            ? "Weight comparison"
            : "Compared with the rest of its versions"}
        </p>
        <For each={b.otherBuilds}>
          {(other) => {
            // "About" before a difference and the conversion note follow the figures on screen: in metric whether
            // either build's grams are converted from its maker's pounds (the difference is then worked out from a
            // converted figure), in imperial whether the difference is worked out from the grams (either build's
            // pounds converted, or the makers' pounds giving none or the other way). A difference too small for a
            // tenth of an ounce shows in grams in imperial too, as exact as in metric, so it follows the metric rule.
            const aboutM = b.converted.weight || other.converted;
            const aboutI = differenceInGrams(b.imperialWeight, other.imperialWeight, other.differenceGrams)
              ? aboutM
              : differenceFromGrams(b.imperialWeight, other.imperialWeight, other.differenceGrams);
            const name = other.comparisonOnly
              ? `the ${other.shortName ?? other.name} version`
              : (other.shortName ?? other.name);
            const noteM = other.converted ? `, converted from the ${whose(other)} pounds` : "";
            const noteI = other.imperialWeight.converted ? `, converted from the ${whose(other)} grams` : "";
            return (
              <p class="gl-o">
                {other.differenceGrams === 0 ? (
                  <>
                    {/* The verdict comes from the grams (rule 3), so it reads the same in both unit systems. */}
                    {aboutM ? "About the same weight as" : "Same weight as"} {name} (
                    {/* The maker's ounces beside our pounds, as on the card. */}
                    <Weight repeat g={other.weightGrams} imperial={formatCardWeight(other.imperialWeight)} />
                    <ByUnits metric={noteM} imperial={noteI} />
                    {/* The same grams with different pounds, or different printed ounces: the deciding figure, as on a
                        joint rank. */}
                    <Show when={imperialApart(b.imperialWeight, other.imperialWeight)}>
                      <span class="u-i">, {formatGrams(b.weightGrams)} each</span>
                    </Show>
                    )
                  </>
                ) : (
                  <>
                    <ByUnits metric={aboutM ? "About " : ""} imperial={aboutI ? "About " : ""} />
                    <Weight
                      repeat
                      g={Math.abs(other.differenceGrams)}
                      imperial={formatWeightDifference(b.imperialWeight, other.imperialWeight, other.differenceGrams)}
                    />{" "}
                    {other.differenceGrams < 0 ? "lighter" : "heavier"} than {name} (
                    {/* The maker's ounces beside our pounds, as on the card, so the difference adds up on screen. */}
                    <Weight repeat g={b.weightGrams} imperial={formatCardWeight(b.imperialWeight)} /> against{" "}
                    <Weight repeat g={other.weightGrams} imperial={formatCardWeight(other.imperialWeight)} />
                    <ByUnits metric={noteM} imperial={noteI} />)
                  </>
                )}
              </p>
            );
          }}
        </For>
      </Show>
    </div>
  );
}

/** The card's data attributes carry the sort keys its listing script reads (filtered lists use `data-t` instead of fabric/class/collab). */
function cardAttributes(model: PublicModel, mixed = false, filtered?: boolean) {
  const keys = cardKeys(model, mixed);
  const [build] = model.builds;
  const figures =
    filtered && model.builds.length > 1
      ? figuresText(model, (b) => fabricGrade(b) || formatFabric(b.fabric), mixed)
      : undefined;
  return {
    "data-model": model.slug,
    "data-figures": figures,
    // With several versions the script works each of these out from the figures (`bagValue`).
    ...(figures
      ? {}
      : {
          "data-weight-g": keys.weight[0],
          // Left out where the card's `data-vol` is one number: the list then sorts by that.
          "data-capacity-l": filtered && !build?.expandsTo && !build?.compressesTo ? undefined : keys.capacity?.[0],
          "data-fabric-sort": keys.fabricSort,
          "data-price": keys.price?.[0],
          "data-gpl": keys.gramsPerLitre?.[0],
        }),
    "data-maker": filtered ? undefined : keys.maker,
    ...(filtered ? {} : { "data-collab": keys.collab, "data-fabric": keys.fabric, "data-class": keys.buildClass }),
  };
}

interface CardProps {
  model: PublicModel;
  drawing: DrawingSet | undefined;
  /** Every set of a bag that has several (`drawingPanels`), for its own page. */
  panels?: readonly DrawingPanelSet[] | undefined;
  rank?: BagRank | undefined;
  /** On a list with the version filters: the card carries what they match on, and links each version. */
  filtered?: boolean;
  combined?: boolean;
}

/** A model's card on the listing: a list item the jump links, sort and filters find, its name a link to the bag's page. */
export function Card(props: CardProps & { pxPerMm: number; mixed?: boolean }) {
  const model = props.model;
  const only = model.builds.length === 1 ? model.builds[0] : undefined;
  const tokens = only && versionTokens(only);
  return (
    <li
      class="card"
      id={`bag-${model.slug}`}
      {...cardAttributes(model, props.mixed, props.filtered)}
      data-t={
        props.filtered
          ? [entryTokens(model), props.combined ? `t${model.category}` : "", tokens?.t].filter(Boolean).join(" ")
          : undefined
      }
      data-vol={props.filtered ? tokens?.vol : undefined}
    >
      <CardContents {...props} />
    </li>
  );
}

/** Both listings keep every view and its reserved image box, even before controls or images arrive. */
function ListingDrawingPanel(props: {
  model: PublicModel;
  builds: readonly PublicBuild[];
  multi: Panes;
  panel?: DrawingPanelSet | undefined;
  drawing: DrawingSet | undefined;
  heightPx: number;
}) {
  const views = drawingViews(props.drawing);
  const stacked = stackedViews(props.model);
  const pairs = stacked
    ? views.map((view) => [view])
    : Array.from({ length: Math.ceil(views.length / 2) }, (_, i) => views.slice(i * 2, i * 2 + 2));
  const hangs = pairs.map((pair) => Math.max(...pair.map(([, drawing]) => viewHang(drawing, props.heightPx))));
  const lowest = Math.max(...hangs);
  const headed = pairs.flatMap((pair) => {
    const [key, drawing] = pair[0] ?? [];
    if (!drawing || drawing.tilt || (key !== "front" && key !== "back")) return [];
    const width = pair.reduce(
      (sum, [view, each]) =>
        sum + listingViewBox(props.drawing, view, each, props.heightPx).width + (view === "iso" ? DRAWING_ISO_GAP : 0),
      0,
    );
    return [{ pair, left: viewMiddle(drawing, props.heightPx), width }];
  });
  const stack = headed.length ? stackRows(headed, DRAWING_PAIR_WIDTH, stacked) : [];
  const places = pairs.map((pair) => stack[headed.findIndex((row) => row.pair === pair)]);
  const line = (key: string, drawing: Drawing) =>
    key === "iso" || drawing.tilt
      ? undefined
      : bodyLine(drawing, props.heightPx, props.builds[0]?.dimensionsMm?.height);
  return (
    <figure class="draw listing-draw" data-scale={drawingBand(props.model)}>
      <Show when={props.drawing} fallback={<p class="no-draw">No drawing yet.</p>}>
        {/* biome-ignore lint/a11y/useSemanticElements: The group contains illustrations, not form controls for a fieldset. */}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll through the drawings even without JavaScript. */}
        <section class="drawing-strip" tabindex="0" aria-label={`Drawings of the ${props.model.name}`} role="group">
          <For each={pairs}>
            {(pair, i) => (
              <div class={i() === 0 ? "dviews v-fs" : "dviews v-bi"}>
                <Pad place={places[i()]} side={1} />
                <For each={pair}>
                  {([key, drawing]) => (
                    <div class={`vw view-${key}`}>
                      {drawing.tilt ? (
                        <TiltedView
                          builds={props.builds}
                          multi={props.multi}
                          drawing={drawing}
                          heightPx={props.heightPx}
                        >
                          <ListingImage set={props.drawing} view={key} drawing={drawing} heightPx={props.heightPx} />
                        </TiltedView>
                      ) : (
                        <>
                          <div class="im">
                            <Show
                              when={key === "front" || (key === "back" && (props.drawing?.side || pair.length === 1))}
                            >
                              <DimRule
                                builds={props.builds}
                                multi={props.multi}
                                dim="height"
                                kind="dh"
                                strutPx={props.heightPx}
                                hang={viewHang(drawing, props.heightPx)}
                                lead={pair[0]?.[0] === key ? places[i()]?.line : undefined}
                              />
                            </Show>
                            <ListingImage set={props.drawing} view={key} drawing={drawing} heightPx={props.heightPx} />
                          </div>
                          <HangRoom
                            px={(hangs[i()] ?? 0) - viewHang(drawing, props.heightPx)}
                            cls={key === "iso" ? "on-wide" : ""}
                          />
                          <Show when={key !== "iso"}>
                            <HangRoom px={lowest - (hangs[i()] ?? 0)} cls="on-strip" />
                          </Show>
                          <Show when={key === "front" || key === "side" || key === "back"}>
                            <DimRule
                              builds={props.builds}
                              multi={props.multi}
                              dim={key === "side" ? "depth" : "width"}
                              kind="dw"
                              line={line(key, drawing)}
                            />
                          </Show>
                        </>
                      )}
                      <ViewLabel line={line(key, drawing)}>{VIEW_NAMES[key] ?? key.replaceAll("-", " ")}</ViewLabel>
                    </div>
                  )}
                </For>
                <Pad place={places[i()]} side={-1} alone={!stacked && pair.length === 1} />
              </div>
            )}
          </For>
        </section>
      </Show>
      <figcaption class="fig-cap">
        <span>{sketchCaption(props.drawing, props.builds[0]?.dimensionsMm != null, props.panel?.name)}</span>
      </figcaption>
    </figure>
  );
}

/** The card's top row: the heading, then each version's price and shop link. */
function CardHead(props: { model: PublicModel; bag?: boolean }) {
  const model = props.model;
  const summary = modelSummary(model);
  const builds = summary.versions;
  const multi = summary.count > 1;
  const subjectOf = (build: PublicBuild) => (multi ? `${model.name} (${versionName(build)})` : model.name);
  return (
    <div class="card-head">
      <CardHeading model={model} bag={props.bag ?? false} />
      <For each={builds}>
        {(build, i) => (
          <Show when={build.listPrice || build.productUrl || build.discontinued || build.limited}>
            <div class="buy" data-bp={pane(multi, i())}>
              <Show when={buildStatus(build)}>
                {(status) => (
                  <span>
                    {multi ? "" : statusScope(model, [build], (b) => buildStatus(b) === status())}
                    {status()}
                  </span>
                )}
              </Show>
              <Show when={build.discontinued}>
                {(offer) => (
                  <>
                    <Show when={props.bag}>
                      <span>Last seen for sale {formatDate(offer().lastSeen)}</span>
                    </Show>
                    <ExtLink href={offer().archived} name={`Archived product page: ${subjectOf(build)}`}>
                      Archived product page
                    </ExtLink>
                  </>
                )}
              </Show>
              <Show when={build.listPrice}>
                {(price) => (
                  <span>
                    <span class="price">{formatPrice(price())}</span>
                    <Unverified when={build.priceSource === null} />
                  </span>
                )}
              </Show>{" "}
              <Show when={build.productUrl}>
                {(url) => (
                  <ExtLink href={url()} name={productLinkName(url(), subjectOf(build))}>
                    View on {hostOf(url())}
                  </ExtLink>
                )}
              </Show>
            </div>
          </Show>
        )}
      </For>
    </div>
  );
}

/** The maker and class open the heading, above the name, so heading navigation hears them in visual order. */
function CardHeading(props: { model: PublicModel; bag?: boolean }) {
  const model = props.model;
  return (
    <h3>
      <span class="brand">
        {props.bag ? "" : `${makerLine(model)} · `}
        {CLASS_NAMES[model.buildClass]}
      </span>{" "}
      <Show when={!props.bag} fallback={model.name}>
        <a class="card-link" href={bagPath(model.slug)}>
          {model.name}
        </a>
      </Show>
    </h3>
  );
}

/** The same card on the bag's own page, whose heading already names the maker and the bag. */
export function BagCard(props: CardProps) {
  return (
    <div class="card">
      <CardContents {...props} />
    </div>
  );
}

function statementSections(statements: PublicModel["makerSays"], builds: readonly PublicBuild[]) {
  const versions = builds.map((build, i) => ({
    bp: String(i + 1),
    lines: statements.filter((line) => applies(line, build)),
  }));
  // Switch the heading too when a version has no statements.
  if (versions.some((group) => !group.lines.length)) {
    return versions
      .filter((group) => group.lines.length)
      .map((group) => ({
        bp: group.bp,
        lines: group.lines.map((said) => ({ said, bp: undefined })),
      }));
  }
  const lines = statements.flatMap((said) => {
    const panes = versions.filter((group) => group.lines.includes(said));
    const targets: (string | undefined)[] =
      panes.length === builds.length ? [undefined] : panes.map((group) => group.bp);
    return targets.map((bp) => ({ said, bp }));
  });
  return [{ bp: undefined, lines }];
}

/** Whether a listing card shows airline fit. NO_CARRY_TYPES in packages/schema/src/bag-types.ts: the web app imports
 *  schema types only. */
export const showsFit = (model: PublicModel): boolean =>
  !["pouch", "dopp-kit", "packing-cube", "laptop-sleeve"].includes(model.category);

/**
 * The size an expanding bag's airline check reads: one bag, so its two volumes, not versions. The bag's controls take any
 * `.bsw` choice and its `data-fit`, the size's row in the airline data (`buildFit`); both values are the one version's
 * place, "1", as the photos are the same bag's. Hidden without scripts, as the check is (`.bands`, bag.css), and when the
 * airline list does not load (`panelRules`). The controls script says a choice in the status line, as for a version, from
 * its label's whole text; the hidden words there keep out of the choice's own name, which the legend already gives.
 */
function FitSizes(props: { model: PublicModel }) {
  const { builds, slug } = props.model;
  return (
    <Show when={builds[0]?.expandsTo?.size && builds[0]}>
      {(build) => (
        <>
          <span class="sr-only" role="status" data-bsw-status />
          <fieldset class="bsw bands">
            <legend>Airline fit at</legend>
            <For each={[litresOf(build()), build().expandsTo?.litres ?? 0]}>
              {(litres, i) => (
                <label class="pill">
                  <input type="radio" name={`fit-${slug}`} value="1" data-fit={i()} checked={i() === 0} />{" "}
                  <span hidden>Airline fit at </span>
                  {formatCapacity(litres)}
                </label>
              )}
            </For>
          </fieldset>
        </>
      )}
    </Show>
  );
}

/** What both cards hold. `pxPerMm`, the listing's drawing scale, is given on the listing only. */
function CardContents(props: CardProps & { pxPerMm?: number }) {
  const bag = props.pxPerMm === undefined;
  const model = props.model;
  const summary = modelSummary(model);
  const builds = summary.versions;
  const multi = summary.count > 1;
  // The summary follows catalogue order even when the listing omits other fabrics.
  const catalogueBuilds = allVersions(model);
  const showFit = showsFit(model);
  const gallery = photoGroups(model, builds);
  // A list card draws one set, with the sizes of the versions it is true of; the bag's page has them all.
  const panels = bag ? (props.panels ?? []) : drawingPanels(model).slice(0, 1);
  const layouts = panelLayouts(model, bag ? panels : []);
  // A card keeps this one set whichever version is chosen, and its caption names the versions it is true of. So for the
  // others the sizes on it stay those of the first of these: never another version's, and never blank.
  const undrawn = bag ? [] : builds.flatMap((_, i) => (panels[0]?.places.includes(i + 1) ? [] : [i + 1]));
  const panesOf = ({ builds: drawn, places }: DrawingPanelSet): Panes =>
    multi && drawn.length > 1 && places.map((place, i) => (i ? [place] : [place, ...undrawn]).join(" "));
  const photos = model.photos?.length ?? 0;
  const claims = model.claims;
  const saidSections = [true, false].flatMap((maker) =>
    statementSections(
      model.makerSays.filter((said) => !said.notMaker === maker),
      builds,
    ).map((section) => ({ ...section, maker })),
  );
  const lines = pointLines(model);
  const pages = bag ? sourcePageNumbers(lines.flatMap((line) => line.sources)) : new Map<string, number>();
  const limit = bag ? Infinity : CARD_POINTS_CAP;
  const forClaims = claimSection(claims.for, builds, limit);
  const againstClaims = claimSection(claims.against, builds, limit);
  const notes = claimSection(claims.notes, builds);
  const pros = [...claims.for, ...claims.against];
  const hasPros = forClaims.lines.length > 0 || againstClaims.lines.length > 0;
  const scoped = hasScopedClaims(model);
  const visibleIn = (points: typeof lines) =>
    !scoped ? undefined : paneList(builds, (build) => points.some((line) => applies(line, build)));
  const reviewLinks = scoped
    ? builds.map((build, i) => ({ bp: pane(multi, i), href: versionPath(model.slug, build.slug) }))
    : [{ bp: undefined, href: `${bagPath(model.slug)}#reviews` }];
  const more = (counts: number[]) =>
    reviewLinks.flatMap((link, i) => {
      const count = (counts[i] ?? 0) - limit;
      return count > 0 ? [{ ...link, count }] : [];
    });
  const perLitre = valuesOf(summary.gramsPerLitre);
  const name = model.name;
  const subjectOf = (build: PublicBuild) => (multi ? `${name} (${versionName(build)})` : name);
  return (
    <>
      <CardHead model={model} bag={bag} />
      <Show when={model.pitch}>
        {(pitch) => {
          const publisher = pitch().source.name;
          // The maker can publish elsewhere too, such as a launch article or a crowdfunding campaign.
          const onProductPage = builds.some((build) => build.productUrl === pitch().source.url);
          const attribution =
            publisher === "EVERGOODS" && publisher === model.brand && onProductPage
              ? "From the EVERGOODS product page"
              : `From ${publisher}`;
          const linkName = `${attribution} for the ${name}`;
          return (
            <p class="pitch">
              {curlyQuotes(pitch().text)}{" "}
              <Show when={bag}>
                <span class="pitch-by">
                  <ExtLink href={pitch().source.url} name={linkName}>
                    {attribution}
                  </ExtLink>
                  <ArchivedCopy href={pitch().source.archived} name={linkName} />
                </span>
              </Show>
            </p>
          );
        }}
      </Show>
      <Show when={multi}>
        <fieldset class="bsw">
          <legend>
            {catalogueBuilds.length > summary.count ? `${summary.count} of ${catalogueBuilds.length}` : summary.count}{" "}
            versions<span class="sr-only"> of the {model.name}</span>
          </legend>
          <For each={builds}>
            {(build, i) => {
              const data = props.filtered ? versionTokens(build) : undefined;
              return (
                <label class="pill" data-t={data?.t} data-vol={data?.vol}>
                  <input
                    type="radio"
                    name={`b-${model.slug}`}
                    value={String(i() + 1)}
                    data-fit={bag || showFit ? catalogueBuilds.indexOf(build) : undefined}
                    data-version={bag ? versionId(build.slug) : undefined}
                    id={bag ? `#${versionId(build.slug)}` : undefined}
                    checked={i() === 0}
                  />{" "}
                  {versionName(build)}
                </label>
              );
            }}
          </For>
        </fieldset>
        {/* The weight and list price change with the switch: the controls script says them here. */}
        <span class="sr-only" role="status" data-bsw-status />
      </Show>
      <div class="card-body">
        <Show
          when={bag && photos + panels.length > 0}
          fallback={
            <DrawingPanel
              model={model}
              builds={panels[0]?.builds ?? builds}
              multi={panels[0] ? panesOf(panels[0]) : multi}
              panel={panels[0]}
              drawing={props.drawing}
              pxPerMm={props.pxPerMm}
            />
          }
        >
          <div class="media-col" data-empty={(photos > 0 && gallery.empty) || undefined}>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the gallery on narrow screens even without JavaScript. */}
            <section class="media" tabindex="0" aria-label={photos > 0 ? "Drawings and photos" : "Drawings"}>
              <Show
                when={panels.length > 0}
                fallback={
                  <DrawingPanel
                    model={model}
                    builds={builds}
                    multi={multi}
                    drawing={props.drawing}
                    pxPerMm={props.pxPerMm}
                  />
                }
              >
                <For each={panels}>
                  {(panel, i) => (
                    <DrawingPanel
                      model={model}
                      builds={panel.builds}
                      multi={panesOf(panel)}
                      panel={panel}
                      layout={layouts[i()]}
                      later={i() > 0}
                      shownFor={multi ? panel.places.join(" ") : undefined}
                      drawing={panel.set}
                      pxPerMm={undefined}
                    />
                  )}
                </For>
              </Show>
              <Show when={photos > 0}>
                {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
                <ul class="photos" role="list">
                  <For each={gallery.tiles}>
                    {({ photo, alt, caption, versions, overflow, note }) => (
                      <li class={photoClass(photo.trim) || undefined} data-bp={versions} data-o={overflow || undefined}>
                        <a href={photo.paths.webp_large} data-viewer="" data-caption={caption}>
                          <picture>
                            <source
                              type="image/avif"
                              srcset={`${photo.paths.avif} 640w, ${photo.paths.avif_large} ${photo.widths[1]}w`}
                              sizes={photoSizes()}
                            />
                            <img
                              src={photo.paths.webp}
                              srcset={`${photo.paths.webp} 640w, ${photo.paths.webp_large} ${photo.widths[1]}w`}
                              sizes={photoSizes()}
                              width="640"
                              height="640"
                              loading="lazy"
                              decoding="async"
                              alt={alt}
                            />
                          </picture>
                          {photo.tile_label ? (
                            <span class="photo-caption">
                              <span class="photo-label">{curlyQuotes(photo.tile_label)}</span>
                              {note ? <span class="photo-note">{note}</span> : ""}
                            </span>
                          ) : (
                            ""
                          )}
                        </a>
                        <span data-photo-credit="" hidden>
                          {photo.credit_url ? (
                            <ExtLink href={photo.credit_url}>{curlyQuotes(photo.credit_text)}</ExtLink>
                          ) : (
                            curlyQuotes(photo.credit_text)
                          )}
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </section>
            <Show when={photos > 0}>
              <Show when={gallery.more}>
                <label class="pill morep" data-bp={gallery.more}>
                  <input type="checkbox" />
                  All photos
                </label>
              </Show>
              <p class="gallery-credit">
                Photos:{" "}
                <For each={gallery.credits}>
                  {({ photo, versions, overflow, after, afterOverflow }, i) => (
                    <span data-bp={[...versions].join(" ")} data-o={overflow.join(" ") || undefined}>
                      {photo.credit_url ? (
                        <ExtLink href={photo.credit_url}>{curlyQuotes(photo.credit_text)}</ExtLink>
                      ) : (
                        curlyQuotes(photo.credit_text)
                      )}
                      <Show when={i() < gallery.credits.length - 1}>
                        <span data-bp={after.join(" ")} data-o={afterOverflow.join(" ") || undefined}>
                          {"; "}
                        </span>
                      </Show>
                    </span>
                  )}
                </For>
              </p>
            </Show>
          </div>
        </Show>
        <div class={bag ? "card-info" : "card-info listing-info"}>
          <For each={builds}>
            {(build, i) => {
              const rows = checklistRows(build);
              return (
                <div class="bp" data-bp={pane(multi, i())}>
                  <div class="card-specs">
                    <Specs
                      build={build}
                      subject={subjectOf(build)}
                      bag={bag}
                      perLitre={
                        bag && summary.current.includes(build) && perLitre && perLitre[0] !== perLitre[1]
                          ? perLitre
                          : undefined
                      }
                    />
                    <Show when={rows.length > 0}>
                      <Checklist rows={rows} subject={subjectOf(build)} bag={bag} />
                    </Show>
                  </div>
                  <Show when={props.filtered}>
                    <p class="more">
                      <a href={versionPath(model.slug, build.slug)}>
                        {versionName(build)}
                        <span class="sr-only"> of the {name}</span>
                      </a>
                    </p>
                  </Show>
                  <Glance
                    build={build}
                    rank={
                      summary.current.includes(build) && build.weightGrams === props.rank?.weightGrams
                        ? props.rank
                        : undefined
                    }
                  />
                </div>
              );
            }}
          </For>
          <Show when={hasPros || notes.lines.length > 0 || saidSections.length > 0}>
            {/* A bag page's `#reviews`: the points and their sources. */}
            <div class="reviews" data-bp={visibleIn(lines)} id={bag ? "reviews" : undefined}>
              <Show when={hasPros}>
                <div class="pros" data-bp={visibleIn(pros)}>
                  <Show when={forClaims.lines.length > 0}>
                    <div class="pc for" data-bp={forClaims.bp}>
                      <h4>For</h4>
                      <Claims claims={forClaims.lines} subject={model.name} pages={pages} sources={bag} />
                      <For each={more(forClaims.counts)}>
                        {({ count, bp, href }) => (
                          <p class="rest" data-bp={bp}>
                            <a href={href}>
                              … {count} more
                              <span class="sr-only">
                                {" "}
                                {count === 1 ? "point" : "points"} for the {model.name}
                              </span>
                            </a>
                          </p>
                        )}
                      </For>
                    </div>
                  </Show>
                  <Show when={againstClaims.lines.length > 0}>
                    <div class="pc against" data-bp={againstClaims.bp}>
                      <h4>Against</h4>
                      <Claims claims={againstClaims.lines} subject={model.name} pages={pages} sources={bag} />
                      <For each={more(againstClaims.counts)}>
                        {({ count, bp, href }) => (
                          <p class="rest" data-bp={bp}>
                            <a href={href}>
                              … {count} more
                              <span class="sr-only">
                                {" "}
                                {count === 1 ? "point" : "points"} against the {model.name}
                              </span>
                            </a>
                          </p>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
              </Show>
              <Show when={notes.lines.length > 0}>
                <div class="pc good" data-bp={notes.bp}>
                  <h4>Notes</h4>
                  <Claims claims={notes.lines} subject={model.name} pages={pages} sources={bag} />
                </div>
              </Show>
              <For each={saidSections}>
                {({ bp: section, lines, maker }) => (
                  // `maker-says` exempts the maker's wording from copy-check; the other lines are the site's own.
                  <div class={`said${maker ? " maker-says" : ""}${section ? " bp" : ""}`} data-bp={section}>
                    <h4>{maker ? "Maker says" : "Features"}</h4>
                    {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
                    <ul class="claims" role="list">
                      <For each={lines}>
                        {({ said, bp }) => (
                          <li class={bp ? "bp" : undefined} data-bp={bp}>
                            {curlyQuotes(said.text)}
                            <Show when={bag}>
                              <span class="sup">
                                <Sources sources={said.sources} subject={model.name} pages={pages} />
                              </span>
                            </Show>
                          </li>
                        )}
                      </For>
                    </ul>
                  </div>
                )}
              </For>
              <Show when={!bag}>
                <For each={reviewLinks}>
                  {({ bp, href }) => (
                    <p class="more" data-bp={bp}>
                      <a href={href}>
                        Sources for these points<span class="sr-only"> for the {model.name}</span>
                      </a>{" "}
                      are on the bag’s page.
                    </p>
                  )}
                </For>
              </Show>
            </div>
          </Show>
          <Show when={!bag && showFit}>
            <div class="af" data-fit={multi ? undefined : catalogueBuilds.indexOf(builds[0])}></div>
          </Show>
          <Show when={bag}>
            <FitSizes model={model} />
            <div class="af" data-slug={model.slug} data-err="The airline list didn’t load. Reopen to retry."></div>
            <details class="bands">
              <summary tabindex="0">Size and weight bands</summary>
            </details>
            <details id="fit">
              <summary tabindex="0">Check by airline</summary>
              <div id="panel">
                <noscript>Checking airlines needs JavaScript.</noscript>
              </div>
            </details>
          </Show>
        </div>
      </div>
    </>
  );
}
