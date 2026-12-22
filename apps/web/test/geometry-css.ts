/** The custom properties `css` gives an element with this `data-geo`, inside one with `card`, each worked out. */
export function readGeometry(
  css: string,
  card: string,
  view?: { name: string; geo: string },
): Record<string, number | string> {
  const props: Record<string, string> = {};
  const apply = (geo: string, name?: string) => {
    for (const [, selector = "", body = ""] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const mark = /^\[data-geo\*="?(\w)"?\]$/.exec(selector)?.[1];
      const matches = mark
        ? geo.includes(mark)
        : selector === "[data-geo]" || selector === `:where(.view-${name})[data-geo]`;
      if (matches)
        for (const declaration of body.split(";")) {
          const [property = "", value = ""] = declaration.split(/:(.*)/s);
          props[property] = value;
        }
    }
    // Substituted where it is declared, as a browser does before the views inherit it.
    for (const [property, value] of Object.entries(props))
      props[property] = value.replace(/var\((--\w+),(\d)\)/g, (_, name: string, or: string) => props[name] ?? or);
  };
  apply(card);
  if (view) apply(view.geo, view.name);
  return Object.fromEntries(
    Object.entries(props).map(([property, value]) => {
      const sum = /^calc\(\(([\d*+ ]+)\)\*([\d.]+)(px|%)(\*-?1)?\)$/.exec(value);
      if (!sum) return [property, value];
      const total = (sum[1] ?? "").split(" + ").reduce((all, term) => {
        const [bit = "", worth = ""] = term.split("*");
        return all + Number(bit) * Number(worth);
      }, 0);
      const result = total * Number(sum[2]) * Number((sum[4] ?? "*1").slice(1));
      return [property, Math.round(result * 100) / 100];
    }),
  );
}
