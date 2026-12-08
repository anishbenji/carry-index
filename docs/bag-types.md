# Bag-type classification reference

Authoritative guide for classifying bags in Carry Journal and Kit Watch. Classify every bag by **physical construction, carry geometry, and normal real-world use**—never by the maker's product name or marketing label.

**Schema status:** accepted with [ADR-0055](adr/0055-bag-types.md), and changed by [ADR-0057](adr/0057-two-sub-styles.md) to allow two sub-styles. Each file in `data/bags/` records the type as `model.category`, one or two sub-styles as `model.sub_styles` (a list, the main one first, left out when none is supported), the modes as `model.carry_modes` and, where step 5 asks for one, `model.category_reason`. The values below are also in `packages/schema/src/bag-types.ts` and `schema/carry-journal.schema.json`; a test compares all three, and an unknown value, a sub-style under another type, a third or repeated sub-style or a missing type or mode stops the build. Whether a `category_reason` is needed is checked in source review, not by code. Keep Kit Watch audit results out of this repository and its pull requests: it is public.

---

## Classification procedure

Run these steps in order for every bag being added or audited:

1. **Inspect the physical build from primary sources** (maker spec sheet and photos from front, back and side); use independent hands-on reviews to cross-check. Verify:
   - **Carry harness & geometry:** number of straps, padding/frame, and where weight sits on the body (back, chest/upper back, hip/side, waist, hand, wheels).
   - **Strap attachment:** angled/winged side anchors vs. vertical top-corner D-rings/clips vs. fixed dual harness vs. clip-on secondary straps.
   - **Closure & silhouette:** fold-over front flap vs. top zip vs. clamshell/split-shell vs. roll-top; vertical vs. horizontal vs. flat envelope vs. cylindrical barrel.
   - **Internal structure, dimensions & volume:** structured frame/stiffeners vs. soft open cavity vs. small divider organiser.
2. **Assign one Primary Type** from the canonical list below. Every model has exactly one primary home.
3. **Apply the Boundary & Tie-Breaker Rules** whenever a bag straddles two types (hybrids, convertibles, or misleading product names).
4. **Assign Sub-Styles and Carry Modes:**
   - Add a **sub-style** where a specific structural variant applies (for example `helmet-bag` under `tote`, `sacoche` under `crossbody`, `haul-pack` under `backpack`). Omit if none applies; never invent one to fill a field. Add a second one only where the [rules below](#rules-from-adr-0055-and-adr-0057) allow it.
   - Record **`carry_modes`** (`hand`, `shoulder`, `backpack_straps`, `wheels`, `waist`) **only** for modes the maker documents and for which everything needed comes with the bag. A secondary or less comfortable mode counts; put its limits in a data note. Improvised rigging the maker does not document never counts. For a bag in the approved rulings, use the modes listed there.
5. **Write `category_reason`** (one concise data-only line that starts with a letter A to Z and has more than one word; never rendered on the public site) whenever the assigned Primary Type departs from the maker's own product name or stated category.

**Done when:** Primary Type is grounded in verified physical specs (not product name), every applicable boundary rule has been checked, any applicable sub-styles and all `carry_modes` that meet step 4 are recorded, and `category_reason` is present for every name departure.

---

## Primary bag types

### Body-carried bags

#### `backpack`
- **Carry & geometry:** Two symmetrical shoulder straps carrying weight vertically against the spine (often with sternum strap, load lifters, or hip belt).
- **Construction:** Built around a back panel and integrated harness (soft or framed); clamshell, panel-load, top-load, or roll-top opening.
- **Normal use:** Hands-free commuting, EDC, day hiking, one-bag travel, or heavy gear haulage (~15–70L+).
- **Sub-styles:** `daypack`, `travel-pack`, `packable-daypack`, `rucksack`, `haul-pack` (framed/integrated-harness duffel-pack).
- **Examples:** Rework Gear Toshi 20L/25L, Fyro Levo 36L, DSPTCH Daypack, Matador 18L Personal Item Travel Pack, Matador 24L Adventure Pack, Matador ReFraction Pro (16L), Pioneer Panda Pack (25L), Pioneer Panda Pack XL (28L), Scarters Terminal Backpack, Almond Oak V1/V2, Piorama Delta (16–42L), **Db Split Duffel 70L (Roamer, Roamer Pro and Weigh Lighter)** (`haul-pack`—see tie-breaker below).

#### `sling`
- **Carry & geometry:** Single strap worn diagonally so the bag rides **high and snug against the chest or upper back**, swinging cleanly to the front for access without removal.
- **Construction:** Strap attaches at **angled side wings or pivoting side anchors** that contour around the torso; quick-adjust and/or quick-release buckle; often a contoured/padded back panel and optional 3-point stabiliser anchor. Compact-to-medium volume (~1–10L).
- **Normal use:** Active, body-hugging hands-free carry with minimal bounce.
- **Sub-styles:** `edc-sling`, `tech-sling`, `camera-sling`.
- **Examples:** Aer Day Sling 4 Max, Fyro Citta 1L/3L, ALPAKA Momentum Sling, NIID NEO Nomad 5L/9L.

#### `crossbody`
- **Carry & geometry:** Single long strap worn diagonally (or straight on one shoulder) so the bag hangs **lower and freer at the hip or side** rather than cinched tight across the upper torso.
- **Construction:** Strap attaches **vertically to the top corners or upper sides** (often detachable via D-rings/swivel clips); upright, flat-envelope, or soft rectangular silhouette; usually top-zip or light magnetic closure (no buckled courier flap). Typical volume ~1–15L.
- **Normal use:** Casual city walking, cafe/commuter carry, flight personal item where you reach straight down from the top.
- **Sub-styles:**
  - `sacoche`: ultra-flat, minimal-depth (~2–8 cm) top-zip envelope crossbody that sits flush against the body (e.g. **Pioneer A4U 2.0**).
  - `commuter-crossbody`: soft, top-zip horizontal shoulder/crossbody sized for a tablet or laptop (e.g. **ALPAKA Flight Satchel**).
  - `mini-crossbody`: compact standalone on-body crossbody (~0.5–2L) built primarily to be worn on its strap rather than nested inside another bag.

#### `hip-pack`
- **Carry & geometry:** Single horizontal strap designed to buckle **around the waist or hips** (front or lumbar). Many users also wear hip packs diagonally across the chest, so check strap geometry rather than user habit alone.
- **Construction:** Horizontal wide-set strap wings extending straight off the left and right edges (aligned to wrap flat around a waist rather than angled upward for diagonal sling carry); usually compact ~1–6L with top or front-panel zip.
- **Normal use:** Trail/outdoor lumbar carry, travel security, or casual waist/crossbody carry.
- **Sub-styles:** `waist-pack`, `lumbar-pack`.

#### `messenger`
- **Carry & geometry:** Single wide, load-bearing strap worn diagonally, cinched **snug across the lower/mid back** (often paired with a 3-point stabiliser strap) and swung forward to open.
- **Construction:** **Landscape (wider-than-tall)** body defined by a **fold-over front flap** (buckles, velcro, or magnetic hooks) that sheds weather and accommodates variable loads, paired with a wide quick-adjust strap (cam buckle or quick-release). Typical volume ~10–25L+.
- **Normal use:** Urban commuting, cycling, and rapid one-handed laptop/cargo haulage.
- **Sub-styles:** `courier-messenger`, `tech-messenger`.
- **Examples:** Matador × Carryology EDX Ultra Messenger (10L).

#### `satchel`
- **Carry & geometry:** Single long strap worn crossbody or over one shoulder, hanging **at the hip/side** at walking pace (not cinched tightly across the back like a courier messenger).
- **Construction:** **Structured flat/gusseted bottom + fold-over front flap** (traditionally secured with buckles, tucks, or straps), often with a single top grab handle. More structured and heritage/smart-casual than a soft crossbody, and less sporty/weather-cinched than a messenger (~6–15L).
- **Normal use:** Work, study, books, folders, or compact laptop carry.
- **Trap:** Brands frequently label soft top-zip laptop crossbodies "satchels" (e.g. ALPAKA Flight Satchel). Without a fold-over flap and structured satchel build, classify as `crossbody`.

---

### Hand-, shoulder- & haul-carried bags

#### `briefcase`
- **Carry & geometry:** **Hand-carried first** via sturdy top grab handle(s) in a horizontal orientation; a detachable shoulder strap is secondary.
- **Construction:** Slim, structured rectangular box built to keep a **laptop, folders, and documents flat and protected**; zippered main compartment (or structured locking flap), business admin panel, and usually a luggage pass-through (~8–18L).
- **Normal use:** Office, corporate commuting, business travel.
- **Sub-styles:** `soft-briefcase`, `3-way-briefpack` (adds stowable backpack straps while keeping briefcase-first horizontal layout), `attache`.
- **Examples:** Mokobara Briefcase (9.5L).

#### `tote`
- **Carry & geometry:** Carried **by hand or looped over one shoulder** via **two parallel top handles** (one anchored to each main face).
- **Construction:** Wide-mouth vertical or horizontal body with one generous open main cavity (open-top, snap, or recessed top zip); minimal rigid harness (~10–35L).
- **Normal use:** Fast drop-in daily carry, work/gym, errands, flight personal item.
- **Sub-styles:**
  - `helmet-bag`: a **broad, shallow** tote with **two short top handles**, a zipped main compartment and **paired exterior front pockets**, in the form of the US military flyer's helmet bag (MIL-B-43290). Pocket construction varies, and modern versions may add a single shoulder strap (e.g. **Db Helmet Bag 32L**).
  - `work-tote`: structured zippered tote with laptop sleeve and shoulder-drop handles (e.g. **ALPAKA Flight Tote L**).
  - `totepack`: tote with stowable or convertible backpack straps. Apply step 4 to record its carry modes.
  - `gear-tote`: oversized rugged haul tote for camp, car, or beach gear.

#### `duffel`
- **Carry & geometry:** **Horizontal cargo haulage** via grab handles (top, side or end) and, where supplied, a single shoulder strap (convertible models add clip-on or stowable backpack straps as a secondary carry mode).
- **Construction:** Elongated cylindrical or boxy **open-cavity hauler** with a long top or U-shaped zip and minimal internal dividers (~25–90L+).
- **Normal use:** Gym, road trips, weekend/checked travel, sports and expedition gear.
- **Sub-styles:** `convertible-duffel` (e.g. **Piorama A10**), `packable-duffel` (e.g. **Matador Freefly**), `gym-duffel`, `expedition-duffel`.
- **Examples:** ALPAKA Momentum Duffel (35L), Matador Freefly (30L), Piorama A10 (31–62L).

#### `weekender`
- **Carry & geometry:** Hand-carried via twin top handles or over one shoulder with a detachable strap.
- **Construction:** Structured, refined **overnight holdall** sitting between a duffel and a large zippered tote—typically leather, waxed canvas, or structured nylon with a wide-arc top zip, flat structured base, and often a separate shoe or laptop compartment (~25–45L).
- **Normal use:** 1–3 night business or leisure trips where a gym/expedition duffel looks too utilitarian.

#### `garment-bag`
- **Carry & geometry:** Hand-carried folded by top handles or over the shoulder via a detachable strap.
- **Construction:** Built around a **hanger hook and full-length flat suiting compartment** that folds or wraps around a central duffel core to transport suits, dresses, or collared shirts with minimal creasing.
- **Normal use:** Formal business travel, weddings, suit transit.
- **Sub-styles:** `folding-garment-sleeve`, `garment-duffel`.

#### `roller`
- **Carry & geometry:** **Wheeled primary carry** pulled via a telescoping handle (2-wheel or 4-wheel spinner), with top/side lift handles.
- **Construction:** Hard-shell (polycarbonate, aluminium, polypropylene) or soft-shell frame with integrated wheel assemblies and rigid base.
- **Normal use:** Air, rail, and hotel travel—carry-on or checked luggage (~30–110L+).
- **Sub-styles:** `carry-on-spinner`, `two-wheel-roller`, `checked-suitcase`, `rolling-duffel`.

---

### Modular organisers & sleeves

All four types below are **primarily strap-free containers built to live inside another bag** (or carried briefly in hand).

#### `pouch`
- **Carry & geometry:** Strap-free (or wrist-loop / optional detachable strap secondary); designed first to organise small items inside a larger bag, pocket, or on MOLLE/belt webbing.
- **Construction:** Small clamshell, accordion, or top-zip container (~0.2–3L) with internal elastic loops, mesh dividers, card/passport slots, or slip pockets.
- **Normal use:** Tech cables/chargers, EDC pocket tools, first aid/repair kits, or travel documents.
- **Sub-styles:** `tech-pouch`, `edc-organizer`, `field-pouch` (first aid/repair), `travel-pouch`.
- **Examples:** Maxpedition pocket organisers, Raide FAR Clamshell, **ALPAKA Flight Pouch Pro** (`travel-pouch`—see tie-breaker below).

#### `dopp-kit`
- **Carry & geometry:** Strap-free grab loop or hanging hook; lives inside travel luggage and sits open on a bathroom counter or hangs on a towel rail.
- **Construction:** Water-resistant, wipe-clean interior lining; wide-mouth or fold-out hanging layout; bottle loops and toothbrush/wet pockets (~1–5L).
- **Normal use:** Toiletries and grooming kit.

#### `packing-cube`
- **Carry & geometry:** Strap-free grab handle only; lives inside backpacks, duffels, or rollers.
- **Construction:** Lightweight rectangular mesh or ripstop fabric box (often with a secondary compression zipper or clean/dirty divider) sized to modularly fill luggage cavities (~2–20L).
- **Normal use:** Clothing organisation and compression inside travel bags.

#### `laptop-sleeve`
- **Carry & geometry:** Strap-free slim protective case carried under the arm or slipped inside a bag without a dedicated laptop bay.
- **Construction:** Thin padded envelope or structured tech folio (~1–3 cm deep) sized to a specific device screen size (13"–16"+), optionally with a flat charger/pen pocket.
- **Normal use:** Standalone device protection inside totes, duffels, or unpadded packs.

---

## Boundary & tie-breaker rules

When a bag fits characteristics of two types, apply the rules that name those types. Use the approved ruling for a model listed at the end. Dimensions and volumes in this guide are typical, not limits.

1. **`sling` vs. `crossbody` (strap geometry & ride height):**
   - Rides **high and snug on chest/upper back** with angled side-wing/pivoting attachment, contoured back, or quick-release/stabiliser ergonomics → **`sling`** (e.g. Aer Day Sling 4 Max, ALPAKA Momentum Sling, Fyro Citta 1L/3L, NIID NEO Nomad 5L/9L).
   - Otherwise, a bag designed to hang **lower at the hip/side**, with vertical top-corner attachments or as a **flat envelope/sacoche** with a straight top zip → **`crossbody`** (e.g. **Pioneer A4U 2.0** → `crossbody`, sub-style `sacoche`).

2. **`crossbody` vs. `messenger` vs. `satchel` (flap & structure):**
   - **No fold-over flap** (top-zip soft shoulder/crossbody bag) → **`crossbody`** (e.g. **ALPAKA Flight Satchel** → `crossbody`, sub-style `commuter-crossbody`).
   - **Fold-over front flap** + wide quick-adjust strap designed to cinch snugly across the back for active commuting → **`messenger`** (e.g. Matador × Carryology EDX Ultra Messenger).
   - **Fold-over front flap** + structured flat-bottom hip/side carry at walking pace → **`satchel`**.

3. **`backpack` vs. `duffel` (carry architecture & frame win over name/volume):**
   - A fixed, ergonomic harness **and** a dedicated back panel or frame define how the bag carries its load → **`backpack`**. Use `haul-pack` for a cargo hauler built this way. *Worked ruling:* **Db Split Duffel 70L (Roamer, Roamer Pro and Weigh Lighter)** → `backpack`, `haul-pack` (`carry_modes: [backpack_straps, hand]`; requires `category_reason`).
   - Otherwise, an open cargo barrel designed for horizontal haulage by its grab handles → **`duffel`**. A single shoulder strap is optional, and clip-on or stowable backpack straps can be a secondary carry.
   - Duffel sub-style: ships with dedicated backpack straps → `convertible-duffel`. Otherwise, packs into its own pocket or a supplied stuff sack → `packable-duffel`. *Worked rulings:* **Piorama A10** → `convertible-duffel` (`carry_modes: [hand, shoulder, backpack_straps]`); **Matador Freefly (30L)** → `packable-duffel` (`carry_modes: [hand, shoulder, backpack_straps]`: Matador documents turning the supplied compression straps into backpack straps, but they are not dedicated ones, so it is not a `convertible-duffel`).

4. **`pouch` vs. `crossbody` (core organiser role & micro-volume win over clip-on straps):**
   - Small bag (usually ≤1L, up to ~3L) built fundamentally as an **internal or handheld organiser** (card slots, passport sleeves, internal loops) → **`pouch`**, even when it ships with a removable wrist or crossbody strap. Apply step 4 to record its carry modes. *Worked ruling:* **ALPAKA Flight Pouch Pro (0.7L)** → `pouch`, sub-style `travel-pouch` (`carry_modes: [hand, shoulder]`).
   - Bag built primarily as an **on-body worn bag** with fixed or dedicated crossbody strap geometry (at any volume, including a `mini-crossbody`) → **`crossbody`** (e.g. Pioneer A4U 2.0), or **`sling`** where rule 1 says so (e.g. Fyro Citta 1L, despite its organiser layout). Volume alone never decides.

5. **`tote` vs. `helmet-bag`:**
   - `helmet-bag` is a **sub-style of `tote`**, not a separate top-level category. A bag in the flyer's helmet bag form (broad and shallow, two short top handles, zipped main compartment, paired front pockets) gets primary **`tote`**, sub-style **`helmet-bag`**. *Worked ruling:* **Db Helmet Bag 32L** → `carry_modes: [hand, shoulder]`.

6. **`briefcase` vs. `crossbody` / `satchel`:**
   - Hand-carried first via one or more sturdy top handles with a slim rigid/semi-rigid laptop-and-document box → **`briefcase`** (e.g. Mokobara Briefcase).
   - Soft, malleable body carried primarily on its shoulder strap with at most a single grab loop → **`crossbody`** (e.g. ALPAKA Flight Satchel).
   - A slim, structured laptop-and-document case built for hand carry first is a **`briefcase`** even with a locking flap. For flap bags carried on the shoulder first, rule 2 decides between `messenger` and `satchel`.

7. **`duffel` vs. `weekender`:**
   - Utilitarian cylindrical/boxy gear hauler (gym, packable, weatherproof, expedition) → **`duffel`**.
   - Structured, dressier overnight holdall built around twin handles and a wide-arc top zip → **`weekender`**.

8. **`pouch` vs. `dopp-kit` / `packing-cube` / `laptop-sleeve`:**
   - Dedicated wipe-clean toiletry/wash bag → **`dopp-kit`**.
   - Clothing compartment/compression box → **`packing-cube`**.
   - Slim protective device envelope/folio → **`laptop-sleeve`**.
   - General tech, EDC tool, first-aid/repair, or passport organiser → **`pouch`**.

9. **`sling` vs. `hip-pack` (strap geometry, not habit):**
   - Strap leaves angled or pivoting side anchors shaped for diagonal wear → **`sling`**, even if it can also be buckled at the waist.
   - Strap leaves wide-set wings straight off the left and right edges, shaped to wrap the waist → **`hip-pack`**, even if it is often worn across the chest.

10. **`backpack` vs. `tote` / `briefcase` (convertibles):**
    - A dedicated back panel and fixed harness define the main carry → **`backpack`**.
    - Otherwise, a structured horizontal document layout and a sturdy top handle define it → **`briefcase`**, sub-style `3-way-briefpack`.
    - Otherwise, paired top handles and a wide drop-in opening define it, and the backpack straps stow or convert → **`tote`**, sub-style `totepack`.

---

## Approved rulings

A dash marks an undecided field. Follow the classification procedure to determine any applicable sub-style or carry modes.

| Bag | Type | Sub-style | `carry_modes` |
|---|---|---|---|
| ALPAKA Flight Satchel | `crossbody` | `commuter-crossbody` | `[shoulder]` |
| Pioneer A4U 2.0 | `crossbody` | `sacoche` | `[shoulder]` |
| Db Split Duffel 70L (Roamer, Roamer Pro and Weigh Lighter) | `backpack` | `haul-pack` | `[backpack_straps, hand]` |
| Db Helmet Bag 32L | `tote` | `helmet-bag` | `[hand, shoulder]` |
| Piorama A10 | `duffel` | `convertible-duffel` | `[hand, shoulder, backpack_straps]` |
| Matador Freefly (30L) | `duffel` | `packable-duffel` | `[hand, shoulder, backpack_straps]` |
| ALPAKA Momentum Duffel (35L) | `duffel` | — | — |
| ALPAKA Flight Pouch Pro (0.7L) | `pouch` | `travel-pouch` | `[hand, shoulder]` |
| ALPAKA Flight Tote L (20L) | `tote` | `work-tote` | `[hand, shoulder]` |
| Mokobara Briefcase (9.5L) | `briefcase` | `soft-briefcase` | `[hand, shoulder]` |
| Matador × Carryology EDX Ultra Messenger (10L) | `messenger` | `tech-messenger` | — |
| Maxpedition pocket organisers | `pouch` | `edc-organizer` | — |
| Raide FAR Clamshell | `pouch` | `field-pouch` | — |

The bags named as `backpack` and `sling` examples above are approved for those types too.

---

## Rules from ADR-0055 and ADR-0057

Accepted with [ADR-0055](adr/0055-bag-types.md); the rules on the main and second sub-style come from [ADR-0057](adr/0057-two-sub-styles.md). The approved rulings above win over this section.

**Carry modes and reasons**

- `waist` is a carry mode: the bag is worn around the waist or hips on its own strap. A backpack's hip belt is part of `backpack_straps`.
- `hand` counts when the maker's own page states or clearly shows a handle made for grabbing or carrying the bag (handle, grab handle, haul loop). A loop only for hanging the bag does not count. Keep the link to the words or the picture.
- `carry_modes` may be empty for `pouch`, `dopp-kit`, `packing-cube` and `laptop-sleeve` only.
- A product name that names no bag type ("Clamshell", "Zipper Pocket") is not a departure, so it needs no `category_reason`.

**The main sub-style and a second one**

- The main sub-style comes first in `sub_styles`. The definitions here and under each type say which it is, unless the owner decides otherwise.
- A bag may have a second, different sub-style of the same type when published evidence shows that it is sold, reviewed or commonly used that way, or when the owner decides it. Keep the link. There is never a third.
- The owner decided `[travel-pack, daypack]` for Aer Travel Pack 4 28L, Db Weigh Lighter Hugger 30L, EVERGOODS CIVIC Travel Bag 26L and ULA Dragonfly 30L.

**Sub-styles that are only named above.** Go down the list for the type; the first one that the evidence from step 1 supports is the main one. Missing evidence for one never blocks a later one. If none is supported, leave the sub-styles out.

| Type | Sub-style | Fits when |
|---|---|---|
| `backpack` | `haul-pack` | Tie-breaker 3 says so |
| | `packable-daypack` | The maker says it packs into its own pocket or a supplied bag |
| | `travel-pack` | The maker calls it a travel or carry-on pack in its name or its own description, and the main compartment opens fully or flat |
| | `rucksack` | The main compartment loads from the top, under a lid or drawstring |
| | `daypack` | The maker sells it for daily carry or day trips |
| `sling` | `camera-sling` | It comes with padded camera dividers |
| | `tech-sling` | It has a pocket or sleeve made for a tablet or laptop |
| | `edc-sling` | Any other sling |
| `hip-pack` | `lumbar-pack` | It is built to sit on the lower back, with a padded back panel and straps that steady the load |
| | `waist-pack` | Any other hip pack |
| `messenger` | `tech-messenger` | It has a pocket or sleeve made for a tablet or laptop |
| | `courier-messenger` | Any other messenger |
| `briefcase` | `3-way-briefpack` | It has stowable backpack straps |
| | `attache` | It is a rigid case that opens on a hinge |
| | `soft-briefcase` | Any other briefcase |
| `duffel` | `convertible-duffel`, `packable-duffel` | Tie-breaker 3 says so |
| | `expedition-duffel` | The maker sells it for expeditions, and it has lash points |
| | `gym-duffel` | It has a separate compartment for shoes or wet kit |
| `garment-bag` | `garment-duffel` | The garment panel wraps around a duffel compartment |
| | `folding-garment-sleeve` | Any other garment bag |
| `roller` | `rolling-duffel` | It is a soft duffel body on wheels |
| | `checked-suitcase` | The maker sells it as checked luggage |
| | `carry-on-spinner` | The maker sells it as a carry-on, and it has four wheels |
| | `two-wheel-roller` | It has two wheels |
| `pouch` | `field-pouch` | The maker sells it for first aid or repairs |
| | `travel-pouch` | It has a place for a passport or travel documents |
| | `tech-pouch` | The maker sells it mainly for cables, chargers or devices |
| | `edc-organizer` | The maker sells it for tools or small everyday items |

`crossbody` and `tote` sub-styles are defined under their types. The other types have none.
