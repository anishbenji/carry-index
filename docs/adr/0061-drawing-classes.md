# 0061: Drawings are to scale and prepared once

**Decision.**

- **Four size classes set the scale,** by a bag's longest published side without straps: up to 30 cm, under 40, up to 60, and up to 80. A larger bag stops
  the build. Each class's limit is drawn at the same length, and there is no smallest height.
- **Sizes of one product share the largest one's scale.** A bag that expands takes its class from the size its page opens on.
- One zoom serves a whole list, so bags can be compared by eye. A bag's own page draws it larger.
- The angled view is as long as the front view. Where straps stand differently, the body is matched instead.
- A bag drawn at another height than its published one is on a short list, and its page says so.
- **Exceptions are data with a reason,** and only the owner adds one. The working rules are in [the public site](../public-site.md#drawings).

**Files.** A tool prepares each drawing once, at import. This repository holds only the prepared file, which the site serves unchanged, and a row with both files'
SHA-256. The raw drawing stays in a private store and is saved there first. Before a merge, the import runs again from the raw store with the
tool on `main`, and every file must be the same byte for byte. A daily run checks every set.

**Why.** Without classes, a pouch and a duffel would look the same size. Public checks can't read the raw drawings, so they can't see one that was damaged
on the way; the check before a merge can. A merge made directly on GitHub skips it.
