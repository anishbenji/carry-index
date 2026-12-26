import type { PublicModel } from "@cj/schema";

/**
 * Chart names that differ from the model's name, by model id. The owner's choice: the chart names no maker, so a
 * generic model name needs its maker here; the page heading, cards and table already show the maker beside it.
 */
export const CHART_NAMES: ReadonlyMap<string, string> = new Map([
  ["matador-18l-personal-item-travel-pack", "18L Personal Item"],
  ["ula-cicada-22l", "Cicada"],
  ["able-carry-daybreaker-2", "Daybreaker 2"],
  ["boundary-supply-errant-pro-x-pac-30l", "ERRANT PRO"],
  ["mission-workshop-meridian-ls", "Meridian LS"],
  ["alpaka-momentum-backpack", "Momentum"],
  ["pioneer-carry-panda-pack", "Panda Pack"],
  ["fyro-tenax-22l", "Tenax"],
  ["db-weigh-lighter-hugger-30l", "Weigh Lighter Hugger"],
  ["almond-oak-25l-v1", "Almond Oak Travel Backpack V1"],
  ["almond-oak-25l-v2", "Almond Oak Travel Backpack V2"],
  ["matador-x-pack-hacker-refraction-pro-packable-backpack", "ReFraction Pro"],
  ["goruck-bullet-ruck-double-compartment-18l", "Bullet Ruck Double"],
]);

export const chartName = (model: Pick<PublicModel, "slug" | "name">): string =>
  CHART_NAMES.get(model.slug) ?? model.name;
