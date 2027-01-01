import type { PublicCatalogue, PublicModel } from "@cj/schema";
import { renderToString } from "@solidjs/web";
import type { LaterBags } from "./BackpacksPage.tsx";
import { BackpacksPage } from "./BackpacksPage.tsx";
import { BagsPage } from "./BagsPage.tsx";
import { showsFit } from "./Card.tsx";
import { ABOUT_PATH, JOURNAL_PATH, LEARN_PATH, MAKERS_PATH, SOURCES_PATH } from "./content-routes.ts";
import type { DrawingPanelSet } from "./drawing-sets.ts";
import type { DrawingSet } from "./drawings.ts";
import type { FabricNoteLink, HomeCount } from "./HomePage.tsx";
import { HomePage, LearnPage } from "./HomePage.tsx";
import type { MakerSections } from "./listing-view.ts";
import type { ContentPage, Post } from "./notes.tsx";
import { ContentPageView } from "./notes.tsx";
import { BagPage, NotFoundPage, SiteLayout } from "./pages.tsx";
import type { BackpackFallback } from "./routes.ts";
import { bagPath, bagsPagePath, HOME_PATH, listPath } from "./routes.ts";
import type { VerifiedAsset } from "./scripts/verified-asset.ts";
import type { BagRank } from "./view.ts";

export type StaticPage =
  | {
      kind: "backpacks";
      group?: import("./directory.ts").CombinedListing;
      models: readonly PublicModel[];
      graflyte?: readonly PublicModel[];
      drawings: Readonly<Record<string, DrawingSet>>;
      references?: PublicCatalogue["references"] | undefined;
      plot?: import("./BackpacksPage.tsx").PlotFrame;
      later?: LaterBags | undefined;
      /** One fabric's page rather than `/backpacks`. */
      fabric?: import("./routes.ts").FabricPage;
      fallback?: BackpackFallback;
    }
  | { kind: "bags"; models: readonly PublicModel[]; number?: number; brief?: boolean; typePages?: readonly string[] }
  | {
      kind: "bag";
      model: PublicModel;
      drawing: DrawingSet | undefined;
      panels?: readonly DrawingPanelSet[];
      references: PublicCatalogue["references"];
      rank?: BagRank | undefined;
      makerSections?: MakerSections | undefined;
    }
  | { kind: "home"; models: readonly PublicModel[]; backpacks: boolean; counts?: readonly HomeCount[] }
  | { kind: "learn"; fabrics: readonly FabricNoteLink[] }
  | { kind: "notFound" }
  | { kind: "content"; content: ContentPage };

/**
 * The server entry of the static build: one page's `<body>` content as HTML. The site plugin
 * (`build/static-site.ts`) loads it through Vite's module runner, where the Solid plugin compiles it for the server
 * in its non-hydratable mode, so the output has no hydration keys; `noScripts` keeps Solid from adding a script. The
 * plugin wraps the result in the document.
 */
/** The page's own path, for the nav's current link; undefined for the 404 page, which is in no section. */
export function currentPath(page: StaticPage): string | undefined {
  if (page.kind === "home") return HOME_PATH;
  if (page.kind === "learn") return LEARN_PATH;
  if (page.kind === "backpacks") return listPath(page) + (page.fallback ? `/${page.fallback}` : "");
  if (page.kind === "bags") return bagsPagePath(page.number ?? 1);
  if (page.kind === "bag") return bagPath(page.model.slug);
  if (page.kind !== "content") return undefined;
  const content = page.content;
  if (content.kind === "journal") return JOURNAL_PATH;
  if (content.kind === "post") return content.post.path;
  if (content.kind === "article") return content.article.sheet.path;
  if (content.kind === "makers") return MAKERS_PATH;
  return content.kind === "about" ? ABOUT_PATH : SOURCES_PATH;
}

/**
 * The mark Solid's server renderer puts between adjacent text parts (`<!--!$-->`), so a client could hydrate each part
 * on its own. These pages never hydrate (the non-hydratable build above; the controls and the listing island work on
 * the DOM as built), so the marks are only nodes the parser makes before the first paint: 447 on the listing (#52).
 * Text and attribute values are escaped and the drawings refuse comments, so the mark appears nowhere else.
 */
const TEXT_MARK = /<!--!\$-->/g;

/** The airline summary's address and digest, and each bag's own numbers: its page's and its cards'. */
export type AirlineData = VerifiedAsset & { own: Record<string, { page: string; card: string }> };

function ownAirlines({ own }: AirlineData, slug: string) {
  const numbers = own[slug];
  if (!numbers) throw new Error(`${slug}: no airline numbers`);
  return numbers;
}

/**
 * `latest` is the newest journal post, if there is one: the home page names it and every page's menu has Journal.
 * The footer links to the lead sections of the listings built for this catalogue. `fit` is the airline summary's
 * address and digest, named on the pages whose scripts read it.
 */
export function renderBody(
  page: StaticPage,
  latest?: Post,
  sections: readonly import("./directory.ts").TypeSection[] = [],
  fit?: AirlineData,
): string {
  const usesFit =
    page.kind === "bag" || (page.kind === "backpacks" && page.fallback !== "compare" && page.models.some(showsFit));
  return renderToString(
    () => (
      <SiteLayout
        current={currentPath(page)}
        units={page.kind === "home" || page.kind === "backpacks" || page.kind === "bags" || page.kind === "bag"}
        home={page.kind === "home"}
        journal={latest !== undefined}
        sections={sections}
        fit={usesFit ? fit : undefined}
        skipTarget={page.kind === "content" && page.content.kind === "article" ? "page" : "start"}
      >
        {page.kind === "backpacks" ? (
          <BackpacksPage {...page} airlines={usesFit && fit ? (slug) => ownAirlines(fit, slug).card : undefined} />
        ) : page.kind === "bags" ? (
          <BagsPage models={page.models} number={page.number} brief={page.brief} typePages={page.typePages} />
        ) : page.kind === "bag" ? (
          <BagPage
            model={page.model}
            drawing={page.drawing}
            panels={page.panels}
            references={page.references}
            rank={page.rank}
            airlines={fit && ownAirlines(fit, page.model.slug).page}
            makerSections={page.makerSections}
          />
        ) : page.kind === "home" ? (
          <HomePage models={page.models} backpacks={page.backpacks} counts={page.counts} latest={latest} />
        ) : page.kind === "learn" ? (
          <LearnPage fabrics={page.fabrics} />
        ) : page.kind === "content" ? (
          <ContentPageView page={page.content} />
        ) : (
          <NotFoundPage />
        )}
      </SiteLayout>
    ),
    { noScripts: true },
  ).replace(TEXT_MARK, "");
}
