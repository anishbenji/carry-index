# How to read a fabric

Fibre, yarn, weave, coating, laminate, and the tests behind the numbers

A bag fabric is a stack of choices: the fibre, how thick the yarn is, how it's woven, what goes on the back. Spec sheets put numbers on some of those choices and say nothing about others. This page explains the building blocks and the tests, so the numbers on the other pages make sense. If you only read one section, read the one on [tests](#tests).

## The fabric classes {#map}

These pages sort bag fabrics by how they're put together, because that decides most of how they behave. It's my grouping, not a textbook one. The standards bodies draw a similar line, though: they treat coated and laminated fabrics separately from plain weaves [^1][^2].

### Woven and coated

A weave with a PU, TPU or silicone coating on the back. Most nylon and polyester bags, and woven UHMWPE such as Venom.

Read more: [Nylon](/fabrics/nylon), [Polyester](/fabrics/polyester), [Venom](/fabrics/uhmwpe#myog).

### Laminated

A woven face, a grid of reinforcing yarns and a waterproof film glued into one sheet, sometimes with a fabric backer.

Read more: [X-Pac](/fabrics/x-pac), [ECOPAK](/fabrics/ecopak), [ULTRA](/fabrics/ultra).

### Unwoven composite

Straight fibres in a grid between two films, with no weave. A woven face can be added on top.

Read more: [DCF](/fabrics/dcf).

### Fused, single polymer

A weave and a film joined by heat with no glue, all polyethylene [^3][^4].

Read more: [Graflyte](/fabrics/graflyte).

Cutting across all four is the fibre. The [UHMWPE page](/fabrics/uhmwpe) covers the fibre most of the catalogue is built on. The [comparison page](/fabrics/compare) puts every class in one table, and the [glossary](/glossary) has the terms.

## Fibres {#fibre}

Three polymers make almost every bag fabric on this site. Nylon is a polyamide, sold as nylon 6 or nylon 6,6, named for the six carbons in their building blocks [^5]. Polyester in bags is PET, the same plastic as drink bottles and the film in laminates [^6][^7]. UHMWPE is polyethylene with extremely long chains [^8]. Nylon and polyester are melt-spun: melted, pushed through tiny holes and drawn out [^9]. UHMWPE is gel-spun, from a solution [^10].

| Fibre | Density g/cm³ | Water uptake in normal air | Melts at | Source |
| --- | ---: | ---: | ---: | --- |
| Nylon 6,6 | 1.14 | 4.0–4.5% | 262 °C | [^11][^12][^13] |
| Nylon 6 | 1.14 | 2.8–5.0% | 220 °C | [^11][^12][^14] |
| Polyester (PET) | 1.38 | 0.4–0.8% | about 254 °C | [^11][^12][^15] |
| UHMWPE | 0.97–0.975 | none | 144–152 °C | [^16][^17][^18] |

Water uptake is "moisture regain", measured at about 65% relative humidity. You'll see nylon quoted at "up to 10%". That's the polymer soaked to saturation in water: 8.5% for nylon 6,6 and 9–10% for nylon 6, by resin data sheets [^13][^14]. In ordinary air it's about half that.

## Denier {#denier}

The "D" in 420D is denier: the weight in grams of 9,000 metres of yarn. The metric alternative is tex, grams per 1,000 metres, or decitex per 10,000. One tex is nine denier, or ten decitex [^19][^20]. The name comes from the denier, an old French coin [^21][^22]. One secondary source traces the odd 9,000 m to old French and Italian silk counts, which weighed a fixed length of silk in coin-weights [^23].

Denier is weight per length, not thickness. A denser fibre packs the same weight into a thinner yarn, so the same denier gives a different thickness in each fibre:

| Fibre, 210 denier | Density g/cm³ | Solid diameter |
| --- | ---: | ---: |
| Nylon | 1.14 | 161 µm |
| Polyester | 1.38 | 147 µm |
| UHMWPE | 0.97 | 175 µm |

The diameters come from a fibre maker's formula, d = 11.89 × √(denier ÷ density) µm [^24]. It treats the yarn as one solid strand. Real yarns are fatter, because the filaments don't pack solid [^19], but the ratios hold. At the same denier a polyester yarn is about 9% thinner than nylon, and UHMWPE about 9% fatter. A 400D UHMWPE yarn is about as thick as a 470D nylon one *(my calculation)*. That's one reason denier alone can't rank fabrics made of different fibres.

## Weaves {#weave}

Warp yarns run along the roll; weft (or fill) yarns run across it [^25]. How they cross decides a lot.

- **Plain:** over one, under one. It has the most crossings, so it's stable and resists snagging, but it's stiffer [^26].
- **Basket:** yarns travel in pairs or groups, which makes it less stable than plain weave [^25][^26]. "Oxford" is usually described as a 2×1 basket, sometimes 2×2, and in bags the word is used loosely [^26][^27].
- **Ripstop:** a plain weave with a grid of stronger yarns, typically every 5–8 mm. Sometimes the grid is two or three fine yarns woven together instead of one thick one [^28]. Grids can be tighter: Ripstop by the Roll's 210D Robic uses 3 mm [^29]. The raised grid is the first thing to scuff [^30].
- **Twill:** floats offset from row to row, making diagonal lines [^26].

### Tear and abrasion pull in opposite directions

A tear concentrates force on the few yarns at its tip. When yarns can bunch together and share that load, the fabric resists tearing better. Textile engineering notes say basket and twill weaves tear harder than plain weave for that reason [^31][^32]. You'll read the opposite surprisingly often, but the evidence points this way.

Abrasion goes the other way. Long floats and fewer crossings wear faster. In one lab study, plain weave lost less to the abradant than twill and satin when rubbed along the warp [^33]. Carryology makes the same point about bags: smooth ballistic nylon tears harder but scuffs worse than textured Cordura [^34][^35].

### Two origin stories, checked

**Ballistic nylon** was a DuPont fabric for WWII flak jackets, meant to stop fragments, not bullets [^34]. By the end of 1943, nylon duck had replaced cotton as the backing for the steel plates in US flyers' armour [^36]. Carryology describes the 1944 fabric as a 2×2 basket weave of 1050D yarn at 18 oz [^34]. Today "ballistic" loosely means any basket-weave nylon from about 840D to 1680D [^34].

**Ripstop** is usually said to come from WWII parachutes. I couldn't find a WWII-era document that shows it. The earliest primary source I found is a 1960 US Army patent that already calls rip-stop threads conventional in parachute cloth [^37]. The military parachute specification for ripstop has revisions back to 1965 [^38]. One fabric writer calls the exact origin "a bit hazy" [^39], and that seems fair.

## Fabric weight {#weight}

Fabric weight is grams per square metre (g/m², or gsm). US sheets use oz/yd²; one oz/yd² is 33.9 g/m² [^40]. For a plain weave you can estimate it from the construction, using a textile lecturer's formula in its denier form [^41]:

g/m² = \[ warp yarns per cm × warp denier × (1 + warp crimp) + weft yarns per cm × weft denier × (1 + weft crimp) \] ÷ 90

Crimp is the extra length a yarn needs to go over and under. It isn't fixed: the lecture's own example uses 2.5% one way and 9% the other [^41].

### Worked example: coated 500D

The US Army's specification for 500D textured nylon duck asks for at least 48 by 35 yarns per inch, which is 18.9 by 13.8 per cm [^42].

| Step | g/m² | Note |
| --- | ---: | --- |
| Yarn only, no crimp | 182 | (18.9 + 13.8) × 500 ÷ 90 |
| + 10% crimp | 200 | an assumption, not a measured figure |
| + PU back coat | 225–234 | 0.75–1.0 oz/yd² of PU, about 25–34 g/m² [^43] |
| Coated 500D as sold | 220–271 | Army coated class: 237–271 [^42]. Shops: 220–271 [^44][^45][^46][^47] |

The first three rows are my arithmetic; the formula is from the lecture notes, the counts and coating from the sources shown. A shop selling 500D Cordura at 240 g/m² lists its PU at 4% of the fabric weight, which is only about 10 g/m² [^48]. Coatings vary.

The [Nylon deep-dive](https://www.reddit.com/r/ManyBaggers/comments/1t696j3/deepdive_nylon/) works this example with 12 by 12 yarns per cm, which gives only about 133 g/m² before crimp and can't reach a real 500D weight. Real 500D bag fabric is woven much tighter than that.

## Coatings and finishes {#coatings}

1. **Woven face** Nylon or polyester yarn, often with a DWR finish on top. [^34]
2. **Coating** Polyurethane (PU), the most common, or TPU, coated onto the back. [^34][^49]

### PU

Polyurethane is the usual back coating on Oxford and Cordura-type nylons. It adds water resistance and a little stiffness [^34]. Its weakness is age. Water slowly breaks PU down by hydrolysis. A US Army lab report notes that ester-type PU is more vulnerable to hydrolysis than ether-type [^50]. The signs are a sticky, then flaking, inside. Storing gear damp makes it worse [^51][^52]. The fix is to strip the old coat (a detergent soak, with rubbing alcohol for stubborn spots) and recoat [^51], which is a big job on a bag.

### TPU

Thermoplastic polyurethane softens with heat, so it can be welded with an iron, hot air or radio frequency instead of sewn. The ether type resists hydrolysis [^49].

### Silicone

Silicone soaks into the weave instead of sitting on top, doesn't go sticky, and can raise tear strength. Only silicone sticks to silicone, though, so ordinary seam tape and sealers won't work [^53][^54].

### DWR and PFAS

DWR, durable water repellent, is a finish on the face that helps water bead up and roll off [^55]. The waterproofing, if there is any, comes from the coating or film behind it. The fluorinated finishes are being phased out: Mammut dropped long-chain C8 in 2015 and started moving off shorter-chain C6 in 2016, aiming to be PFC-free by 2025 [^56]. Fabric makers label the fluorine-free finish "C0" [^57]. Mammut says PFC-free DWR doesn't stand up to washing and wear as well, so it needs refreshing [^56].

The law is pushing too. California's AB 1817 explicitly covers backpacks. Since 1 January 2025 it has banned regulated PFAS at 100 ppm total organic fluorine, falling to 50 ppm from 1 January 2027 [^58][^59]. The EU's PFHxA restriction applies from 10 October 2026 for consumer clothing, accessories and footwear, and from October 2027 for other textiles [^59]. That's why newer fabric listings make a point of saying "C0".

## Laminates {#laminates}

A laminate is layers bonded into one sheet. Bag laminates borrow their layout from racing sails [^60]:

- **Face:** the woven outside you see and scuff.
- **Scrim:** an open grid of strong yarns laminated in for stability [^61]. Dimension-Polyant calls its scrim X-PLY; Challenge calls its version CrossPly [^57][^62].
- **Film:** a continuous plastic sheet, usually PET, which is what makes the fabric waterproof [^60][^63].
- **Backer:** an optional thin weave inside that protects the film and holds stitches.

Films are measured in mil: a thousandth of an inch, or 25.4 µm. So 0.25 mil is 6.35 µm, 0.5 mil is 12.7 µm and 0.75 mil is about 19 µm [^40]. Watch for "mm" where "mil" is meant. Respected sources slip on this, and a 0.5 mm film would be 39 times thicker than the real thing [^64][^65].

The layer drawings for each fabric are on its own page: [X-Pac](/fabrics/x-pac#build), [ECOPAK](/fabrics/ecopak#build), [ULTRA](/fabrics/ultra#build) and [DCF](/fabrics/dcf#build).

## Delamination {#delamination}

The word covers two different failures, and it helps to keep them apart:

- **Laminate delamination:** the bonded face, scrim and film come apart. This is the X-Pac, ECOPAK and ULTRA concern.
- **Coating peel:** the PU on the inside of a coated nylon bag flakes off. Tom Bihn's guide to "delamination" is about this kind [^66].

### What holds a laminate together

Glue. Dimension-Polyant uses a "cross-linking sailcloth adhesive system" and doesn't name the chemistry [^67]. Challenge says its proprietary adhesive contains no toxic solvents or VOCs [^68]. ALUULA's Graflyte has no adhesive at all [^3]. Even so, Arc'teryx's care label for its Graflyte pack warns of delamination after long exposure to high heat [^69].

### What the sources say causes it

- **Washing machines and dryers.** X-Pac forbids both, and Extremtextil says machine washing or tumbling causes delamination [^67][^70].
- **Creasing in the same place.** Film wear shows first at edges and hard creases, so roll the fabric rather than folding it on one line *(reviewer)* [^71].
- **Heat.** Neither Dimension-Polyant nor Challenge publishes a heat limit. Tom Bihn warns that heat weakens the bond of PU coatings, which is a fair caution for any glued fabric [^66].

### Does it happen?

Yes, sometimes. A pack maker reported X-Pac panels losing their waterproof layer [^72], and owners report first-generation ULTRA delaminating after thru-hike mileage [^73]. Mountain Laurel Designs said in 2023 it expected the newer ULTRA X fabric to resist it better *(maker claim)* [^74]. These are owner and maker forum reports, not studies. Nobody has published a rate.

### Care that helps

Spot clean with mild soap and no machines. Dry the bag fully before storing it. Keep it out of hot cars. Don't fold it the same way every time. Patch damage on the film side with tape made for that fabric [^66][^67][^75]. I found no maker method for re-bonding a delaminated panel.

## Tests {#tests}

Every number on a fabric sheet comes from a test. Different tests measure different things in different ways, and there's no reliable formula for converting one into another. ASTM's own summaries describe tear and abrasion results as comparative: good for ranking similar fabrics tested the same way, not absolute properties [^76][^77]. The Elmendorf tear standard adds that technicians may not get good agreement on some fabrics [^78].

So the first question for any number is: which test? Bag makers often don't say.

### Tear

Every common tear test starts with a cut and measures the force to keep the tear going, not to start one [^76][^79].

| Test | How it works | Who uses it here | Source |
| --- | --- | --- | --- |
| ASTM D2261 tongue | A slit specimen pulled apart slowly on a tensile tester; reports peak force or the average of the five highest peaks | Challenge (ULTRA, ECOPAK); Extremtextil for some X-Pac | [^76] |
| ASTM D1424 Elmendorf | A falling pendulum rips a pre-cut specimen | Venom; UltraStretch | [^78] |
| ASTM D5587 trapezoid | A trapezoid specimen with a cut, pulled slowly | — | [^79] |
| ISO 13937-2 trouser | Two "legs" of a cut specimen pulled apart | Some European nylons | [^48][^80] |
| Mil-C-21189 slit | One value for the whole fabric | Dyneema composites | [^81] |

I found no published conversion between any of these.

### Tensile

Grab tests (ASTM D5034) clamp the middle of a wider strip; strip tests (D5035) pull the full width. ASTM says the two can't be directly compared, because the unclamped yarns in a grab test help carry load [^82][^83]. A grab result printed "per inch" is ambiguous for the same reason.

### Abrasion

| Test | How it works | Unit | Source |
| --- | --- | --- | --- |
| Taber, ASTM D3884 | A sample spins under two abrasive wheels. Loads of 250, 500 or 1,000 g per wheel; wheels range from resilient, mild-to-medium ones such as CS-10 to vitrified-clay, medium-to-coarse ones such as H-18. The end point is agreed per test: broken yarns, worn-through coating, weight loss or strength loss. | cycles | [^84][^85][^86][^87] |
| Martindale, ASTM D4966 / ISO 12947 | A small disc is rubbed in a looping figure against wool at 9 or 12 kPa. ISO 12947-2 excludes coated and laminated fabrics. | rubs or cycles | [^2][^88][^89] |
| Wyzenbeek, ASTM D4157 | Back-and-forth rubbing over a cylinder covered in cotton duck or wire screen; woven fabrics only | double rubs | [^90][^91] |

These don't convert. The Association for Contract Textiles says there's no correlation between Wyzenbeek and Martindale results [^91], and a fabric-finish maker says the results aren't directly comparable or convertible [^92]. Even within Taber, the wheel and load must match before two results mean anything together [^84].

This is the big gap in bag-fabric marketing. Dimension-Polyant and Challenge both print abrasion as "ASTM 3884" with no wheel, load or end point [^63][^93]. Within one maker's range the numbers probably compare fairly. Across makers, a big gap means something; a small one may not. ASTM itself says D3884 results don't predict wear life unless they're tied to real-use data [^77].

### Waterproofing

Hydrostatic head (AATCC 127, ISO 811) clamps the fabric and raises water pressure on one side until the third drop comes through [^94][^95]. It's quoted in mm of water, bar or psi. One bar is about 10,200 mm of water and 14.5 psi, so the "13.8 bar" on X-Pac and ULTRA sheets is about 140 m of water and 200 psi [^40]. Older European sheets may say EN 20811, the withdrawn predecessor of ISO 811 [^96][^97]. ASTM D751's Mullen-type tester applies much higher pressures than a water column [^1][^98]. None of the laminate makers say which method gives their 13.8 bar.

How much pressure does real life apply? Rain, even wind-driven, comes nowhere near test pressures. Kneeling or sitting on soaked ground has been estimated at 1.7–3.4 bar [^98]. By that estimate the laminates' 13.8 bar has margin to spare, while DCF's 2 bar is right in the range. Reviews of laminate packs bear that out: where water got in, it was at closures and zips, not through the fabric [^99][^100][^101].

### Other numbers you'll see

Seam strength (ASTM D1683) breaks a sewn seam [^102]. Air permeability (ASTM D737) measures airflow through the fabric; a fully coated fabric such as Venom scores zero [^103][^104].

## What sheets leave out {#missing}

- **Hand.** How a fabric feels: stiffness, drape, crispness, texture. There are lab systems that measure parts of it, but bag-fabric sheets never report them [^105].
- **Noise.** I found no measurement of how much a laminate crinkles. You'll have to rely on reviews, and on the makers who sell "soft" or "silent" versions.
- **Real wear.** Every ASTM abrasion summary warns against reading lab cycles as wear life [^77][^90][^106].
- **Long-term ageing.** Film life, adhesive life and UV over years. A Backpacking Light analysis notes that the long-term performance of fused laminates isn't yet established by independent testing [^107].
- **The bag.** Zips, seams, coatings on webbing and the cut of the panels decide more about a bag's life and weatherproofing than a few hundred Taber cycles.

## How these pages label claims {#labels}

Every figure links to the source it was checked against. Where a claim isn't a test result, it's tagged:

- *(maker claim)* The maker says so, with no test or no method.
- *(retailer)* A shop's description or advice.
- *(reviewer)* A published review or test by someone independent.
- *(owner report)* Forum posts and buyer reviews. Real experience, but one person's.
- *(my calculation)* Arithmetic I did from published figures.
- *(my view)* Where the opinion is mine.

Where sources disagree, both figures are shown, with the maker's first.
