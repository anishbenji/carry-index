# Bag-type classification reference

Authoritative guide for classifying bags in Carry Journal and Kit Watch. Classify every bag by **physical construction, carry geometry, and normal real-world use**—never by the maker's product name or marketing label.

**Schema status (ADR-0054 / proposed ADR-0055):** [ADR-0054](adr/0054-category-model.md) currently fixes five broad `category` values (`backpacks`, `shoulder-bags`, `duffels`, `luggage`, `pouches`) and eight `styles`. The owner has decided to supersede ADR-0054's five-category model with the finer primary types and sub-styles defined below; [ADR-0055](adr/0055-bag-types.md) (Proposed) specifies the schema and address changes. Until ADR-0055 is accepted and the schema change lands on `main`, classify bags against this document and flag any enum value not yet accepted by `packages/schema` and `schema/carry-journal.schema.json`.

---

## Classification procedure

Run these steps in order for every bag being added or audited:

1. **Inspect physical build from primary sources** (maker spec sheet, photos from front/back/side, and independent hands-on reviews). Verify:
   - **Carry harness & geometry:** number of straps, padding/frame, and where weight sits on the body (back, chest/upper back, hip/side, waist, hand, wheels).
   - **Strap attachment:** angled/winged side anchors vs. vertical top-corner D-rings/clips vs. fixed dual harness vs. clip-on secondary straps.
   - **Closure & silhouette:** fold-over front flap vs. top zip vs. clamshell/split-shell vs. roll-top; vertical vs. horizontal vs. flat envelope vs. cylindrical barrel.
   - **Internal structure & volume:** structured frame/stiffeners vs. soft open cavity vs. small divider organiser.
2. **Assign one Primary Type** from the canonical list below. Every model has exactly one primary home.
3. **Apply the Boundary & Tie-Breaker Rules** whenever a bag straddles two types (hybrids, convertibles, or misleading product names).
4. **Assign Sub-Style and Carry Modes:**
   - Add a **sub-style** where a specific structural variant applies (for example `helmet-bag` under `tote`, `sacoche` under `crossbody`, `haul-pack` under `backpack`). Omit if none applies; never invent one to fill a field.
   - Record **`carry_modes`** (`hand`, `shoulder`, `backpack_straps`, `waist`, `wheels`) **only** for modes the maker ships and supports out of the box (never DIY rerouting of compression straps).
5. **Write `category_reason`** (one concise data-only line; never rendered on the public site) whenever the assigned Primary Type departs from the maker's own product name or stated category.

**Done when:** Primary Type is grounded in verified physical specs (not product name), every applicable boundary rule has been checked, sub-style and out-of-the-box `carry_modes` are recorded, and `category_reason` is present for every name departure.

---

## Primary bag types

### Body-carried bags

#### `backpack`
- **Carry & geometry:** Two symmetrical shoulder straps carrying weight vertically against the spine (often with sternum strap, load lifters, or hip belt).
- **Construction:** Built around a back panel and integrated harness (soft or framed); clamshell, panel-load, top-load, or roll-top opening.
- **Normal use:** Hands-free commuting, EDC, day hiking, one-bag travel, or heavy gear haulage (~15–70L+).
- **Sub-styles:** `daypack`, `travel-pack`, `packable-daypack`, `rucksack`, `haul-pack` (framed/integrated-harness duffel-pack).
- **Examples:** Rework Gear Toshi 20L/25L, Fyro Levo 36L, DSPTCH Daypack, Matador ReFraction Pro, Pioneer Panda Pack, Almond Oak V1/V2, Piorama Delta, **Db Split Duffel 70L** (`haul-pack`—see tie-breaker below).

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
  - `helmet-bag`: derived from the USAF flyer's helmet bag (MIL-B-43290)—**oversized, tall/square, flat-when-empty** main cavity (~18–35L) with **two signature deep pleated/gusseted exterior front pockets**, a wide top zip, **dual short top grab handles**, and a **detachable or tuckable single shoulder/crossbody strap** (e.g. **Db Helmet Bag 32L**).
  - `work-tote`: structured zippered tote with laptop sleeve and shoulder-drop handles (e.g. **ALPAKA Flight Tote L**).
  - `totepack`: tote with stowable/convertible backpack straps (`carry_modes: [hand, shoulder, backpack_straps]`).
  - `gear-tote`: oversized rugged haul tote for camp, car, or beach gear.

#### `duffel`
- **Carry & geometry:** **Horizontal cargo haulage** via paired wrap-around side/top handles, end haul handles, and a detachable single shoulder strap (convertible models add clip-on or stowable backpack straps as a secondary carry mode).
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

When a bag fits characteristics of two types, apply these rules in order:

1. **`sling` vs. `crossbody` (strap geometry & ride height):**
   - Rides **high and snug on chest/upper back** with angled side-wing/pivoting attachment, contoured back, or quick-release/stabiliser ergonomics → **`sling`** (e.g. Aer Day Sling 4 Max, ALPAKA Momentum Sling, Fyro Citta 1L/3L, NIID NEO Nomad 5L/9L).
   - Hangs **lower at the hip/side** from vertical top-corner attachments, or is a **flat envelope/sacoche** with a straight top zip → **`crossbody`** (e.g. **Pioneer A4U 2.0** → `crossbody`, sub-style `sacoche`).

2. **`crossbody` vs. `messenger` vs. `satchel` (flap & structure):**
   - **No fold-over flap** (top-zip soft shoulder/crossbody bag) → **`crossbody`** (e.g. **ALPAKA Flight Satchel** → `crossbody`, sub-style `commuter-crossbody`).
   - **Fold-over front flap** + wide quick-adjust strap designed to cinch snugly across the back for active commuting → **`messenger`** (e.g. Matador × Carryology EDX Ultra Messenger).
   - **Fold-over front flap** + structured flat-bottom hip/side carry at walking pace → **`satchel`**.

3. **`backpack` vs. `duffel` (carry architecture & frame win over name/volume):**
   - Integrated ergonomic **backpack harness** (padded straps, sternum strap, load lifters, and/or internal frame) **with no single duffel shoulder strap** → **`backpack`** (sub-style `haul-pack`). *Worked ruling:* **Db Split Duffel 70L** → `backpack` (`carry_modes: [backpack_straps, hand]`; requires `category_reason`).
   - Soft cylindrical or boxy **duffel barrel** with duffel grab handles and a single duffel shoulder strap, where backpack straps are clip-on add-ons or rerouted compression straps → **`duffel`** (sub-style `convertible-duffel` or `packable-duffel`). *Worked rulings:* **Piorama A10** → `duffel` (`carry_modes: [hand, shoulder, backpack_straps]`); **Matador Freefly** → `duffel` (`carry_modes: [hand, shoulder]`, since compression-strap backpack carry is secondary/makeshift).

4. **`pouch` vs. `crossbody` (core organiser role & micro-volume win over clip-on straps):**
   - Micro-volume (~≤1L) bag built fundamentally as an **internal or handheld organiser** (card slots, passport sleeves, internal loops) that ships with removable wrist/crossbody straps → **`pouch`** (with `carry_modes: [hand, shoulder]`). *Worked ruling:* **ALPAKA Flight Pouch Pro (0.7L)** → `pouch` (sub-style `travel-pouch`).
   - Bag built primarily as an **on-body worn bag** with fixed or dedicated crossbody strap geometry (and larger everyday-carry volume) → **`crossbody`** (e.g. Pioneer A4U 2.0).

5. **`tote` vs. `helmet-bag`:**
   - `helmet-bag` is a **sub-style of `tote`**, not a separate top-level category. Any classic flyer's helmet bag (square flat-when-empty silhouette, twin deep front pockets, top zip, dual grab handles + tuckable/detachable shoulder strap) gets primary **`tote`**, sub-style **`helmet-bag`**, `carry_modes: [hand, shoulder]` (e.g. **Db Helmet Bag 32L**).

6. **`briefcase` vs. `crossbody` / `satchel`:**
   - Hand-carried first via dual structured top handles with a slim rigid/semi-rigid laptop-and-document box → **`briefcase`** (e.g. Mokobara Briefcase).
   - Soft, malleable body carried primarily on its shoulder strap with only a single grab loop → **`crossbody`** (e.g. ALPAKA Flight Satchel).

7. **`duffel` vs. `weekender`:**
   - Utilitarian cylindrical/boxy gear hauler (gym, packable, weatherproof, expedition) → **`duffel`**.
   - Structured, dressier overnight holdall built around twin handles and a wide-arc top zip → **`weekender`**.

8. **`pouch` vs. `dopp-kit` / `packing-cube` / `laptop-sleeve`:**
   - Dedicated wipe-clean toiletry/wash bag → **`dopp-kit`**.
   - Clothing compartment/compression box → **`packing-cube`**.
   - Slim protective device envelope/folio → **`laptop-sleeve`**.
   - General tech, EDC tool, first-aid/repair, or passport organiser → **`pouch`**.
