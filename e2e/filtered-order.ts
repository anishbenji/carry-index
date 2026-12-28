import { modelSummary, modelsByLightest } from "../apps/web/src/view.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";

/**
 * The order of a list with a filter that every version of these bags passes: a filtered list places each bag by the
 * version it opens on, which is not always its lightest. Bags of one weight keep the unfiltered order.
 */
export const filteredByLightest = (models: readonly PublicModel[]): PublicModel[] => {
  const opening = (model: PublicModel) => modelSummary(model).versions[0].weightGrams;
  return modelsByLightest(models).sort((a, b) => opening(a) - opening(b));
};
