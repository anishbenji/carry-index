// Work on Card's escaped output so equality includes every link, accessible name and imperial conversion.
// Only accept complete, flat rows from the two spec lists and the comparison paragraphs.
const PANE =
  /<div class="bp" data-bp="(\d+)"><div class="card-specs"><dl class="specs">(.*?)<\/dl>(?:<dl class="specs card-checklist">(.*?)<\/dl>)?<\/div><div class="ataglance"><h4>At a glance<\/h4>(.*?)<\/div><\/div>/g;

function versions(values: string[]): string {
  const groups = new Map<string, number[]>();
  for (const [i, value] of values.entries()) {
    if (!value) continue;
    const group = groups.get(value);
    if (group) group.push(i + 1);
    else groups.set(value, [i + 1]);
  }
  return [...groups]
    .map(([value, ids]) => (ids.length === values.length ? value : value.replace(">", ` data-bp="${ids.join(" ")}">`)))
    .join("");
}

function sharedRow(rows: string[]): string {
  const head = rows[0]?.split("<dd>")[0];
  if (!head || !rows.every((row) => row.startsWith(`${head}<dd>`) && row.endsWith("</dd></div>")))
    return versions(rows);
  const values = rows.map((row) => row.slice(head.length, -6));
  // A common measurement can still have a different source for every version.
  const credits = values.map(
    (value) =>
      value.match(/<span class="sub"> ?per <a [^>]*>[^<]*<\/a>(?: \(<a [^>]*>[^<]*<\/a>\))?<\/span>/)?.[0] ?? "",
  );
  const common = credits[0] ? values[0]?.split(credits[0]) : undefined;
  if (common?.length === 2 && credits.every((credit, i) => credit && values[i] === common.join(credit))) {
    return `${head}${common.join(versions(credits))}</div>`;
  }
  return `${head}${versions(values)}</div>`;
}

// Consume rows only from the front, preserving each version's reading order even when optional rows differ.
function merge(sections: string[], glance = false): string | undefined {
  const lists: string[][] = sections.map(
    (section) => section.match(glance ? /<p [^>]*>.*?<\/p>/g : /<div[^>]*>.*?<\/div>/g) ?? [],
  );
  if (lists.some((list, i) => list.join("") !== sections[i])) return;
  let out = "";
  while (true) {
    const first = lists.flatMap((list) => list.slice(0, 1));
    const row = first.find((value) => !lists.some((list) => list.indexOf(value) > 0)) ?? first[0];
    if (!row) return out;
    if (
      !glance &&
      first.length === lists.length &&
      first.every((value) => value.split("<dd>")[0] === row.split("<dd>")[0])
    ) {
      out += sharedRow(first);
      for (const list of lists) list.shift();
    } else {
      out += versions(lists.map((list) => (list[0] === row ? (list.shift() ?? "") : "")));
    }
  }
}

export function shareBagSpecs(body: string, count: number): string {
  const panes = [...body.matchAll(PANE)];
  if (count < 2 || panes.length !== count || panes.some((m, i) => Number(m[1]) !== i + 1)) return body;
  const specs = merge(panes.map((m) => m[2] ?? ""));
  const checks = panes.map((m) => m[3] ?? "");
  // The checklist's presence also sets the column layout.
  if (checks.some(Boolean) && !checks.every(Boolean)) return body;
  const checklist = merge(checks);
  const glance = merge(
    panes.map((m) => m[4] ?? ""),
    true,
  );
  if (!specs || checklist === undefined || !glance) return body;
  const extra = checklist ? `<dl class="specs card-checklist">${checklist}</dl>` : "";
  const shared = `<div class="bp"><div class="card-specs"><dl class="specs">${specs}</dl>${extra}</div><div class="ataglance"><h4>At a glance</h4>${glance}</div></div>`;
  return body.replace(panes.map((m) => m[0]).join(""), () => shared);
}
