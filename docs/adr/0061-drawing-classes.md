# 0061: Drawings are to scale and prepared once

**Decision.**

- **Four size classes set the scale,** by a bag's longest published side without straps ([the classes](../public-site.md#drawings)). A bag larger than the
  last stops the build. Each class's limit is drawn at the same length, and there is no smallest height.
- **Sizes of one product share the largest one's scale.** A bag that expands takes its class from the size its page opens on.
- One zoom serves a whole list, so bags can be compared by eye. A bag's own page draws it larger.
- The angled view is as long as the front view. Where straps stand differently, the body is matched instead.
- A bag drawn at another height than its published one has the reason beside its drawings, and its page says so.
- **What was measured or chosen for a bag stays beside its drawings,** in `measures.json`, written by hand and not published. A choice gives its reason.
  Bags that are sizes of one product and share a class say so there too, and the build works out which class. No code names a bag.
  [Who may change it](../deploy.md#who-merges-what).

**Files.** A tool prepares each drawing once, at import. This repository holds only the prepared file, which the site serves unchanged, and a row with both files'
SHA-256. The raw drawing stays in a private store and is saved there first. Before a merge, the import runs again from the raw store with the
tool on `main`, and the SVGs and their prepared rows must come out the same, byte for byte. A daily run checks every set.

**Why.** Without classes, a pouch and a duffel would look the same size. Public checks can't read the raw drawings, so they can't see one that was damaged
on the way; the check before a merge can. A merge made directly on GitHub skips it.
