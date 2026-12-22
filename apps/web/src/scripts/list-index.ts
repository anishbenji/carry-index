import { COMBINED } from "./combined-off.ts";

/**
 * A numbered list's index: what the filters and the sort read of every bag, in columns, so that a list of 1,000 bags costs
 * about as much as one page of cards. The build writes it (`build/list-index.ts`) and proves that `readIndex` gives back
 * exactly the attributes the cards had; the cards themselves then ship without them.
 */
export interface ListIndex {
  build: string;
  /** What the place lines call a bag. */
  o: string;
  /** The makers' names. */
  a: string[];
  /** Each distinct value once: a bag's maker tokens, its other tokens, a version's fabric tokens, a fabric's name. */
  m: string[];
  k: string[];
  f: string[];
  g: string[];
  /** One entry per bag, in the list's order: slug (without its maker where it starts with it), card file, versions. */
  s: string[];
  c: string[];
  n: number[];
  M: number[];
  K: number[];
  /** Twice the bag's place by weight, plus one when it shares it; 1 or 0 for the heaviest. Empty where bags have none. */
  r: number[];
  /** One entry per version, bag by bag: fabric tokens, fabric name, grams, litres, price (0 for none). */
  F: number[];
  G: number[];
  w: number[];
  l: number[];
  p: number[];
  /** Data attributes, by their `dataset` names, the columns cannot give back, by bag: the build writes them whole. */
  x: Record<string, Attributes>;
  /** One file per page of the unfiltered list, with that page's cards in order. */
  P: string[];
  /** The grams each of a joint place's bags has, where the line names them. */
  d: Record<string, string>;
}
export type Attributes = Partial<Record<string, string>>;
export interface IndexedBag {
  slug: string;
  card: string;
  attributes: Attributes;
  /** Per version of a bag with several: its own tokens and volume. */
  versions: [tokens: string, vol: string][];
  /** The place line, and the grams it names. */
  rank: string;
  grams: string;
}

const ends = (values: number[]) => [Math.min(...values), Math.max(...values)] as const;

const ordinal = (n: number): string =>
  n + (n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th"));

export function placeLine(code: number, noun: string): string {
  const at = code >> 1;
  const place = !at ? "heaviest" : at === 1 ? "lightest" : `${ordinal(at)} lightest`;
  const line = code & 1 ? `Joint ${place}` : place.charAt(0).toUpperCase() + place.slice(1);
  return `${line} ${noun} listed`;
}

/** A bag's attributes from its versions' figures. */
export function attributesOf(
  tokens: string,
  figures: [grams: number, litres: number, price: number, fabrics: string, fabric: string][],
): Attributes {
  const [weight, heaviest] = ends(figures.map(([grams]) => grams));
  const rates = figures.map(([grams, litres]) => Math.round((grams / litres) * 10) / 10);
  const prices = figures.flatMap(([, , price]) => price || []);
  const [first] = figures;
  const [low, high] = ends(figures.map(([, litres]) => litres));
  const several = figures.length > 1;
  const out: Attributes = {
    weightG: `${weight}`,
    fabricSort: [...new Set(figures.map(([, , , , fabric]) => fabric))].join(" / "),
    gpl: `${Math.min(...rates)}`,
    t: several ? tokens : `${tokens} ${first?.[3]}`,
  };
  if (heaviest > weight) out.weightMax = `${heaviest}`;
  if (prices.length) out.price = `${Math.min(...prices)}`;
  if (several) {
    out.capacityL = `${low}`;
    if (high > low) out.capacityMax = `${high}`;
    out.figures = JSON.stringify(
      figures.map(([grams, litres, price, , fabric], i) => [`${i + 1}`, grams, litres, price || "", rates[i], fabric]),
    );
  } else out.vol = `${low}`;
  return out;
}

export function readIndex(index: ListIndex): IndexedBag[] {
  let at = 0;
  return index.s.map((name, i) => {
    const maker = index.m[index.M[i] as number] as string;
    const figures = Array.from({ length: index.n[i] as number }, () => {
      const v = at++;
      return [
        index.w[v],
        index.l[v],
        index.p[v],
        index.f[index.F[v] as number],
        index.g[index.G[v] as number],
      ] as Parameters<typeof attributesOf>[1][number];
    });
    const rank = index.r[i];
    return {
      slug: (name[0] === "-" ? maker.split(" ")[0]?.slice(1) : "") + name,
      card: index.c[i] as string,
      attributes: index.x[i] ?? attributesOf(`${maker} ${index.k[index.K[i] as number]}`, figures),
      versions: figures.length > 1 ? figures.map((figure) => [figure[3], `${figure[1]}`]) : [],
      rank: COMBINED || rank === undefined ? "" : placeLine(rank, index.o),
      grams: index.d[i] ?? "",
    };
  });
}

/** Gives a card, or a stand-in for one not fetched yet, what the filters and the sort read. */
export function dress(el: HTMLElement, { attributes, versions, rank, grams }: IndexedBag): void {
  const pills = [...el.querySelectorAll<HTMLElement>(".bsw .pill")];
  for (const name in attributes) {
    let value = attributes[name] ?? "";
    // The figures name a version by its number; a card has its slug.
    if (name === "figures" && pills.length)
      value = value.replace(/\["(\d+)"/g, (_, n) => `["${pills[n - 1]?.dataset.version}"`);
    el.dataset[name] = value;
  }
  pills.forEach((pill, i) => {
    [pill.dataset.t, pill.dataset.vol] = versions[i] ?? [];
  });
  for (const line of COMBINED ? [] : el.querySelectorAll(".gl-rank:empty")) {
    line.textContent = rank;
    if (grams) {
      const each = el.ownerDocument.createElement("span");
      each.className = "u-i";
      each.textContent = `(${grams} each)`;
      line.append(" ", each);
    }
  }
}
