# Bag types

How to classify a bag, for both apps. **A bag's type comes from how it is built, not its name.** The values are also in
`packages/schema/src/bag-types.ts` and `schema/carry-journal.schema.json`; a test holds all three together. The bag files hold the owner's
rulings, with [a few listed below](#rulings-the-bag-files-dont-hold), and those win over this guide. Reasons: [bag types](adr/0055-bag-types.md). Keep Kit Watch results out of this repository.

## What gets an entry

- **Each size is its own entry.** Each fabric, and any colour that changes a figure, is its own version.
- A feature, or a "limited" or "discontinued" label, belongs to the version it is true of ([a bag's record](adr/0054-category-model.md)).

## Steps

1. **Look at the build:** the maker's specifications and photos from front, back and side, checked against hands-on reviews. Note the straps and
   where they join, the opening, the shape and the inside.
2. **Pick one type.** Where two fit, use the numbered rules below. Volumes here are typical, not limits.
3. **Pick a sub-style** only where the evidence supports one. A second needs the bag to meet both definitions, with a link to published evidence that it is
   sold, reviewed or used that way, or the owner's decision. The main one goes first. There is never a third.
4. Record **`carry_modes`** (`hand`, `shoulder`, `backpack_straps`, `wheels`, `waist`): each way the maker documents, with everything it needs in the
   box. A lesser way counts; an improvised one doesn't.
5. Write **`category_reason`**, one line that is never shown, when the type departs from the maker's name for the bag.
6. **Suggest a class** ([below](#structured-ultralight-or-packable)).

On ways to carry:

- `waist` means worn round the waist on its own strap. A backpack's hip belt is part of `backpack_straps`.
- `hand` needs a handle the maker states or clearly shows for carrying. A loop for hanging the bag doesn't count.
- `carry_modes` may be empty for `pouch`, `dopp-kit`, `packing-cube` and `laptop-sleeve` only.

## Primary bag types

### Worn on the body

#### `backpack`
- Two shoulder straps and a back panel carry the load on the spine. About 15–70 L.
- **Sub-styles:** `daypack`, `travel-pack`, `packable-daypack`, `rucksack`, `haul-pack`

#### `sling`
- One diagonal strap from angled or pivoting side anchors holds it high and snug on the chest or upper back. About 1–10 L.
- **Sub-styles:** `edc-sling`, `tech-sling`, `camera-sling`

#### `crossbody`
- One long strap from the top corners lets it hang lower and freer at the hip. No flap. About 1–15 L.
- **Sub-styles:**
  - `sacoche`: a very flat top-zip envelope, about 2–8 cm deep.
  - `commuter-crossbody`: a soft, wide top-zip bag sized for a tablet or laptop.
  - `mini-crossbody`: about 0.5–2 L, made to be worn on its strap, not kept inside another bag.

#### `hip-pack`
- One strap leaves the left and right edges on wide, straight wings, to wrap the waist. About 1–6 L.
- **Sub-styles:** `waist-pack`, `lumbar-pack`

#### `messenger`
- A wide body with a fold-over flap and a wide, quick-adjusting strap that cinches it across the back. About 10–25 L.
- **Sub-styles:** `courier-messenger`, `tech-messenger`

#### `satchel`
- A structured, flat-bottomed body with a fold-over flap, hanging at the side. About 6–15 L. Without the flap and structure, a bag its maker calls a
  satchel is a `crossbody`.

### Carried by hand, on the shoulder or on wheels

#### `briefcase`
- A slim, structured box for a laptop and papers, carried by its top handle first. About 8–18 L.
- **Sub-styles:** `soft-briefcase`, `3-way-briefpack`, `attache`

#### `tote`
- Two parallel top handles, one on each main face, and a wide mouth. About 10–35 L.
- **Sub-styles:**
  - `helmet-bag`: broad and shallow, with two short handles, a zipped main space and paired front pockets, after the US military flyer's helmet bag.
  - `work-tote`: a structured zipped tote with a laptop sleeve and handles long enough for the shoulder.
  - `totepack`: a tote with backpack straps that stow or convert.
  - `gear-tote`: a large, tough tote for camp, car or beach gear.

#### `duffel`
- A long, open cargo body carried level by its handles. Any strap comes second. About 25–90 L.
- **Sub-styles:** `convertible-duffel`, `packable-duffel`, `gym-duffel`, `expedition-duffel`

#### `weekender`
- A smarter, structured overnight bag with twin top handles, a wide curved zip and a flat base. About 25–45 L.

#### `garment-bag`
- Built round a hanger hook and a full-length flat space for a suit or dress.
- **Sub-styles:** `folding-garment-sleeve`, `garment-duffel`

#### `roller`
- Wheels and a pull-out handle, with a hard or soft shell.
- **Sub-styles:** `carry-on-spinner`, `two-wheel-roller`, `checked-suitcase`, `rolling-duffel`

### Kept inside another bag

#### `pouch`
- A small organiser with loops, dividers or slip pockets. About 0.2–3 L.
- **Sub-styles:** `tech-pouch`, `edc-organizer`, `field-pouch`, `travel-pouch`

#### `dopp-kit`
- A wash bag: wipe-clean lining, and a wide mouth or a fold-out hanging layout. About 1–5 L.

#### `packing-cube`
- A light fabric box for clothes, sized to fill luggage. About 2–20 L.

#### `laptop-sleeve`
- A thin padded case for one screen size.

## Boundary rules

Data notes name these by number, so the numbers never change.

1. **Sling or crossbody:** high and snug, with angled or pivoting anchors, a shaped back or a stabiliser strap, is a `sling`. Otherwise, lower at the side, with straps
   from the top corners or a flat envelope, is a `crossbody` (Pioneer A4U 2.0).
2. **Crossbody, messenger or satchel:** no flap is a `crossbody` (ALPAKA Flight Satchel). A flap and a wide quick-adjusting strap, made to cinch across the back, is
   a `messenger`. A flap and a structured flat bottom, hanging at the side, is a `satchel`.
3. **Backpack or duffel:** a fixed harness and a back panel or frame make a `backpack`, and a cargo hauler built that way is a `haul-pack` (Db Split Duffel 70L). An open
   cargo body carried by its handles is a `duffel`. It is a `convertible-duffel` if dedicated backpack straps come with it; otherwise, a `packable-duffel` if it packs into its
   own pocket or a supplied sack.
4. **Pouch or crossbody:** a small organiser first is a `pouch`, even with a removable strap (ALPAKA Flight Pouch Pro). One made to be worn, with a fixed or
   dedicated strap, is a `crossbody`, or a `sling` under rule 1. Volume alone never decides.
5. **Helmet bag:** a sub-style of `tote`, not a type.
6. **Briefcase, crossbody or satchel:** a slim laptop-and-document case carried by hand first is a `briefcase`, even with a locking flap. A soft body carried on its strap,
   with at most one grab loop, is a `crossbody`. For a flap bag carried on the shoulder first, use rule 2.
7. **Duffel or weekender:** plain gear hauler, or smarter overnight bag with twin handles and a wide curved zip.
8. **Pouch or its neighbours:** for toiletries a `dopp-kit`, for clothes a `packing-cube`, for one device a `laptop-sleeve`. Any other organiser is a `pouch`.
9. **Sling or hip pack:** the strap's shape decides, not how people wear it. Angled anchors are a `sling`; straight side wings are a `hip-pack`.
10. **Backpack, tote or briefcase:** a back panel and fixed harness that define the main carry make a `backpack`. Otherwise a level document layout and a sturdy top
    handle make a `briefcase`, sub-style `3-way-briefpack`. Otherwise paired handles and a wide opening make a `tote`, sub-style `totepack`.

## Choosing the sub-style

Go down the type's rows. The first one the evidence supports is the main sub-style; if none is, leave it out.

| Type | Sub-style | Fits when |
|---|---|---|
| `backpack` | `haul-pack` | rule 3 says so |
| | `packable-daypack` | the maker says it packs into its own pocket or a supplied bag |
| | `travel-pack` | the maker calls it a travel or carry-on pack, and the main space opens fully or flat |
| | `rucksack` | it loads from the top, under a lid or drawstring |
| | `daypack` | the maker sells it for daily use or day trips |
| `sling` | `camera-sling` | it comes with padded camera dividers |
| | `tech-sling` | it has a pocket made for a tablet or laptop |
| | `edc-sling` | any other |
| `hip-pack` | `lumbar-pack` | it is built for the lower back, with a padded panel and straps that steady the load |
| | `waist-pack` | any other |
| `messenger` | `tech-messenger` | it has a pocket made for a tablet or laptop |
| | `courier-messenger` | any other |
| `briefcase` | `3-way-briefpack` | it has backpack straps that stow |
| | `attache` | it is a rigid case that opens on a hinge |
| | `soft-briefcase` | any other |
| `duffel` | `convertible-duffel`, `packable-duffel` | rule 3 says so |
| | `expedition-duffel` | the maker sells it for expeditions, and it has lash points |
| | `gym-duffel` | it has a separate space for shoes or wet kit |
| `garment-bag` | `garment-duffel` | the garment panel wraps round a duffel |
| | `folding-garment-sleeve` | any other |
| `roller` | `rolling-duffel` | it is a soft duffel on wheels |
| | `checked-suitcase` | the maker sells it as checked luggage |
| | `carry-on-spinner` | the maker sells it as a carry-on, and it has four wheels |
| | `two-wheel-roller` | it has two wheels |
| `pouch` | `field-pouch` | the maker sells it for first aid or repairs |
| | `travel-pouch` | it has a place for a passport or travel papers |
| | `tech-pouch` | the maker sells it mainly for cables, chargers or devices |
| | `edc-organizer` | the maker sells it for tools or small everyday things |

### Rulings the bag files don't hold

| Bag | Ruling |
|---|---|
| Matador × Carryology EDX Ultra Messenger 10L | `messenger`, `tech-messenger`. Its file names no sub-style yet |
| Db Split Duffel 70L in Roamer and Roamer Pro | `backpack`, `haul-pack`, `[backpack_straps, hand]`, as its Weigh Lighter version |
| Maxpedition pocket organisers | `pouch`, `edc-organizer` |
| Raide FAR Clamshell | `pouch`, `field-pouch` |
| NIID NEO Nomad 5L and 9L | `sling` |

## Structured, ultralight or packable

`build_class` is a claim about the bag, and a filter. One model suggests it by this method, another checks it, and the owner sees it on the approval sheet.
**A choice the owner makes stays; later reviews don't change it.**

- **Packable:** made to be packed away: into its own pocket or pouch, to a stated packed size, or as a spare that folds flat. A bag for regular use that also
  folds flat is one of the other two.
- **Ultralight** needs both: light for its type and size, and built to be light, with thin fabric and little or no frame, foam or hardware.
- **Structured** is everything else.

How to judge:

- Compare weight for volume (g/L) with bags of the same type and near the same volume, never with one fixed limit. Small bags run higher.
- Use the lightest version's g/L at the main volume, not expanded, ready to carry and without optional parts. Judge the class on the build all versions share.
- Materials and build count too. Look at them first for duffels, because big ones reach a low g/L easily.
- With no usable weight or volume, judge the build and mark the class low confidence.
- The maker's word "ultralight" or "packable" isn't evidence by itself.

All versions share the bag's class. A version built differently can have its own; the field for that comes with the first bag that needs it.
