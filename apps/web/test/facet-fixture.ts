/** Minimal panel for the script tests with hand-written cards and tables. */
export function facetFixture(makers: string[], count: number) {
  return `<section class="controls listing-controls" data-facets aria-label="Sort and filter backpacks" hidden>
    <div class="facet-bar">
      <button data-facets-open aria-controls="facets" aria-expanded="false">Filter and sort</button>
      <button data-facets-apply class="off">Apply shared filters and sort</button>
    </div>
    <div class="facets" id="facets" data-makers='${JSON.stringify(makers)}' data-priced data-fabrics hidden>
      <fieldset class="control-group" data-volume-group><legend>Volume (L)</legend>
        <div class="volume-fields"><label>From<input type="number" id="volume-from"></label>
        <label>To<input type="number" id="volume-to"></label></div>
        <span id="volume-error"></span>
      </fieldset>
    </div>
  </section><p role="status" data-count>${count} backpacks</p>`;
}
