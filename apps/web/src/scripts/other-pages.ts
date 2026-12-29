/**
 * The rows on the other numbered pages of `/bags` (ADR-0056 amendment, 28 Dec 2026). The filters and sorts work on every
 * bag, so the first use of them reads the other pages, each a page of the site as it is, and moves their rows into this
 * one, hidden. The browser parses each page itself: `XMLHttpRequest` gives a document that runs no script, and takes no
 * string, which the site's Trusted Types policy would refuse.
 */
const WAIT_MS = 10_000;

const page = (href: string): Promise<Document> =>
  new Promise((resolve, reject) => {
    // An address with filters has its requests under way (`early-rows.ts`). One that failed is asked for again.
    const { early = {} } = window as { early?: Record<string, XMLHttpRequest> };
    const under = early[href];
    delete early[href];
    const request = under ?? new XMLHttpRequest();
    const done = () => (request.status === 200 && request.response ? resolve(request.response) : reject());
    request.onload = done;
    request.onerror = request.ontimeout = reject;
    if (!under) {
      request.open("GET", href);
      request.responseType = "document";
    }
    if (request.readyState === 4) done();
    else request.timeout = WAIT_MS;
    if (!under) request.send();
  });

/** Which build a page is from (`build/site.ts`). */
const buildOf = (page: Document) => page.querySelector<HTMLElement>("[data-build]")?.dataset.build;
const rowsIn = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(".dir [data-model]")];

export interface OtherPages {
  /** The rows this page came with. */
  own: ReadonlySet<Element>;
  /** The first page's address, which a filtered list has too. */
  base: string;
  /** The address of the page with this id, if one of the others has it. */
  find(id: string): Promise<string | undefined>;
  /** Puts every other page's rows in the list, hidden, in the order of the whole list. */
  load(): Promise<void>;
  /** Shows the page as one with every bag, or as the numbered page it is. */
  show(all: boolean): void;
}

export function otherPages(doc: Document, list: HTMLElement, total: number): OtherPages {
  const nav = doc.querySelector<HTMLElement>("[data-pages]");
  const links = [...(nav?.querySelectorAll("a") ?? [])];
  const heading = doc.querySelector("h1");
  const names = [heading?.textContent ?? "", doc.title] as const;
  const jumps = [...doc.querySelectorAll<HTMLAnchorElement>(".jump a")].map(
    (link) => [link, link.getAttribute("href") ?? ""] as const,
  );
  let asked: Promise<Document[]> | undefined;
  const read = () => {
    asked ??= Promise.all(links.map((link) => (link.hasAttribute("aria-current") ? doc : page(link.pathname)))).catch(
      (error) => {
        asked = undefined;
        throw error;
      },
    );
    return asked;
  };
  return {
    own: new Set<Element>(rowsIn(doc)),
    base: links[0]?.pathname ?? "",
    async find(id) {
      return links[(await read()).findIndex((from) => from.getElementById(id))]?.pathname;
    },
    async load() {
      const pages = await read();
      // After a publish, a page can list a bag this one has, or lack one that neither has.
      const ids = pages.flatMap(rowsIn).map(({ id }) => id);
      if (ids.length !== total || new Set(ids).size !== total || pages.some((from) => buildOf(from) !== buildOf(doc))) {
        asked = undefined;
        throw new Error("other bags");
      }
      const sections = new Map<string, HTMLElement>();
      for (const from of pages) {
        if (from !== doc) for (const row of rowsIn(from)) row.hidden = true;
        for (const section of from.querySelectorAll<HTMLElement>(".dir > section")) {
          const started = sections.get(section.id);
          // A type cut between pages is one again, in the section this page has if it has one.
          const kept = started && list.contains(started) ? started : section;
          if (from !== doc) section.hidden = true;
          if (started) {
            const more = kept === started ? section : started;
            const rows = more.lastElementChild?.children ?? [];
            kept.lastElementChild?.[kept === started ? "append" : "prepend"](...rows);
          }
          sections.set(section.id, kept);
        }
      }
      // The sections have these ids now.
      for (const [link] of jumps) link.parentElement?.removeAttribute("id");
      const all = [...sections.values()];
      const at = all.findIndex((section) => list.contains(section));
      const after = all.slice(at + list.children.length);
      list.prepend(...all.slice(0, at));
      list.append(...after);
    },
    show(all) {
      if (nav) nav.hidden = all;
      const name = (text: string) => (all ? text.replace(/ · Page \d+/, "") : text);
      if (heading) heading.textContent = name(names[0]);
      doc.title = name(names[1]);
      for (const [link, href] of jumps) link.setAttribute("href", all ? link.hash : href);
    },
  };
}
