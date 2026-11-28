/**
 * Build-time Solid 2 control markup rendered with `hidden` so pages with scripts disabled show no dead controls
 * (`contract-v29-scripts.md`). Revealed and wired at runtime by `src/scripts/controls.ts` and `src/scripts/listing.ts`.
 */

export function PrefsControls() {
  return (
    <div class="controls prefs-controls" data-controls="prefs" hidden>
      <fieldset class="control-group">
        <legend class="sr-only">Theme</legend>
        <button type="button" data-theme-set="system" aria-pressed="true">
          System
        </button>
        <button type="button" data-theme-set="light" aria-pressed="false">
          Light
        </button>
        <button type="button" data-theme-set="dark" aria-pressed="false">
          Dark
        </button>
      </fieldset>
      <fieldset class="control-group">
        <legend class="sr-only">Units</legend>
        <button type="button" data-units-set="metric" aria-pressed="true">
          Metric
        </button>
        <button type="button" data-units-set="imperial" aria-pressed="false">
          Imperial
        </button>
      </fieldset>
    </div>
  );
}

export function ListingControls() {
  return (
    <section class="controls listing-controls" data-controls="listing" aria-label="Sort and filter backpacks" hidden>
      <div class="control-field">
        <label for="cj-sort">Sort</label>
        <select id="cj-sort" data-sort-select>
          <option value="weight-asc">Weight: lightest first</option>
          <option value="weight-desc">Weight: heaviest first</option>
          <option value="capacity-asc">Capacity: smallest first</option>
          <option value="capacity-desc">Capacity: largest first</option>
          <option value="maker-asc">Maker: A to Z</option>
          <option value="fabric-asc">Fabric: A to Z</option>
        </select>
      </div>
      <div class="control-field">
        <label for="cj-filter-maker">Maker</label>
        <select id="cj-filter-maker" data-filter-maker>
          <option value="">All makers</option>
        </select>
      </div>
      <div class="control-field">
        <label for="cj-filter-fabric">Fabric</label>
        <select id="cj-filter-fabric" data-filter-fabric>
          <option value="">All fabrics</option>
        </select>
      </div>
      <button type="button" class="control-reset" data-filter-reset hidden>
        Reset filters
      </button>
      <p class="listing-status" role="status" aria-live="polite" data-listing-status />
    </section>
  );
}
