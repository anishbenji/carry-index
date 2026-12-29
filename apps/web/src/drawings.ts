/**
 * Which committed line drawing belongs to which bag page: model slug to the drawing set's folder under `drawings/`
 * (git-tracked files only). The build copies every approved view into the site, cleaned (`build/drawings.ts`).
 * A model with no entry shows no drawing.
 */
export const DRAWINGS: Readonly<Record<string, string>> = {
  "carryology-essentials-sling": "carryology-essentials-sling",
  "pioneer-carry-a4u-sling-2-0": "pioneer-carry-a4u-sling-2-0",
  "aer-day-sling-4-max": "aer-day-sling-4-max-ultra",
  "able-carry-core-sling-plus": "able-carry-core-sling-plus",
  "rework-toshi-sling-6l-v2": "rework-toshi-sling-6l-v2",
  "able-carry-daybreaker-2": "able-carry-daybreaker-2",
  "able-carry-max-edc": "able-carry-max-edc",
  "able-carry-daily-plus-21l": "able-carry-daily-plus-21l",
  "able-carry-thirteen-daybag-13l": "able-carry-thirteen-daybag-13l",
  "alpaka-momentum-duffel": "alpaka-momentum-duffel",
  "alpaka-momentum-sling": "alpaka-momentum-sling",
  "alpaka-pivot-backpack-18l": "alpaka-pivot-backpack-18l",
  "alpaka-pivot-duffel-28l": "alpaka-pivot-duffel-28l",
  "alpaka-pivot-tote-28l": "alpaka-pivot-tote-28l",
  "aer-city-pack-2": "cp2",
  "aer-city-pack-pro-2-20l": "cpp2-20",
  "aer-city-pack-pro-2-24l": "cpp2",
  "aer-travel-pack-4-28l": "tp4",
  "aer-travel-pack-4-35l": "tp4-35",
  "alpaka-momentum-backpack": "mmtm",
  "ctactical-ct15-lite": "ct15l",
  "ctactical-ct15-plus": "ct15p",
  "ctactical-ct21-lite": "ct21l",
  "ctactical-ct21-plus": "ct21p",
  "db-weigh-lighter-hugger-30l": "wlh30",
  "dsptch-daypack": "dpx10",
  "evergoods-civic-travel-bag-26l": "ctb26",
  "matador-18l-personal-item-travel-pack": "matador-18l-personal-item-travel-pack",
  "matador-edx": "edx",
  "fyro-levo-36l": "levo36",
  "pioneer-carry-panda-pack": "pioneer-carry-panda-pack",
  "boundary-supply-errant-pro-x-pac-30l": "boundary-supply-errant-pro-x-pac-30l",
  "almond-oak-25l-v2": "ao25v2",
  "matador-24l-adventure-pack": "matador-24l-adventure-pack",
  "rework-toshi-pack-25l-v2": "toshi25",
  "fyro-tenax-22l": "fyro-tenax-22l",
  "matador-x-pack-hacker-refraction-pro-packable-backpack": "matador-x-pack-hacker-refraction-pro-packable-backpack",
  "mission-workshop-meridian-ls": "mission-workshop-meridian-ls",
  "rework-toshi-pack-20l-v2": "toshi20",
  "mokobara-briefcase": "mokobara-briefcase",
  "tomtoc-explorer-t21-s": "tomtoc-explorer-t21-s",
  "scarters-terminal-backpack-t2": "scarters-terminal-backpack-t2",
  "scarters-terminal-backpack-v1": "scarters-terminal-backpack",
  "tortuga-superlite-backpack": "slite",
  "tortuga-superlite-daily": "slited",
  "ula-cicada-22l": "cicada",
  "ula-dragonfly-30l": "dfly",
  "ula-dragonfly-36l": "dfly36",
  "almond-oak-25l-v1": "ao25",
  "fyro-citta-sling-1l": "fyro-citta-sling-1l",
  "fyro-citta-sling-3l": "fyro-citta-sling-3l",
  "aer-sling-bag-3": "aer-sling-bag-3",
  "moment-everything-sling-4l": "moment-everything-sling-4l",
  "evergoods-civic-access-pouch-0-5l": "evergoods-civic-access-pouch-0-5l",
  "evergoods-civic-access-pouch-1l": "evergoods-civic-access-pouch-1l",
  "evergoods-civic-access-pouch-2l": "evergoods-civic-access-pouch-2l",
  "alpaka-flight-pouch": "alpaka-flight-pouch",
  "alpaka-flight-pouch-pro": "alpaka-flight-pouch-pro",
  "evergoods-civic-half-zip-22l": "chz22",
  "evergoods-civic-half-zip-26l": "chz26",
  "evergoods-civic-travel-bag-20l": "ctb20",
  "evergoods-civic-travel-bag-35l": "ctb35",
  "evergoods-civic-panel-loader-16l": "cpl16",
  "evergoods-civic-panel-loader-24l": "cpl24",
  "evergoods-mountain-panel-loader-22l": "mpl22",
  "alpaka-flight-sling-1l": "alpaka-flight-sling-1l",
  "alpaka-flight-sling-2l": "alpaka-flight-sling-2l",
  "alpaka-flight-tote-l": "alpaka-flight-tote-l",
  "alpaka-flight-tote-m": "alpaka-flight-tote-m",
  "niid-neo-n1l": "niid-neo-n1l",
  "niid-neo-n2": "niid-neo-n2",
  "alpaka-flight-satchel": "alpaka-flight-satchel",
  "alpaka-flight-sling-pro-2-5l": "alpaka-flight-sling-pro-2-5l",
  "aer-day-sling-4": "aer-day-sling-4",
  "aer-pro-sling": "aer-pro-sling",
  "aer-city-sling-3": "aer-city-sling-3",
  "aer-travel-sling-2": "aer-travel-sling-2",
  "aer-street-sling": "aer-street-sling",
  "aer-go-sling-2": "aer-go-sling-2",
  "aer-go-pack-2": "aer-go-pack-2",
  "db-weigh-lighter-backpack-25l": "db-weigh-lighter-backpack-25l",
  "db-weigh-lighter-sling-10l": "db-weigh-lighter-sling-10l",
  "db-weigh-lighter-split-duffel-70l": "db-weigh-lighter-split-duffel-70l",
  "dsptch-unit-sling-bag": "dsptch-unit-sling-bag",
  "dsptch-unit-shoulder-bag": "dsptch-unit-shoulder-bag",
  "cotopaxi-allpa-28l-travel-pack": "cotopaxi-allpa-28l-travel-pack",
  "cotopaxi-allpa-35l-travel-pack": "cotopaxi-allpa-35l-travel-pack",
  "cotopaxi-allpa-42l-travel-pack": "cotopaxi-allpa-42l-travel-pack",
  "cotopaxi-allpa-18l-daypack": "cotopaxi-allpa-18l-daypack",
  "cotopaxi-allpa-26l-daypack": "cotopaxi-allpa-26l-daypack",
  "cotopaxi-allpa-30l-gear-hauler-tote": "cotopaxi-allpa-30l-gear-hauler-tote",
  "cotopaxi-allpa-60l-gear-hauler-tote": "cotopaxi-allpa-60l-gear-hauler-tote",
  "goruck-bullet-ruck-classic-15l": "goruck-bullet-ruck-classic-15l",
  "goruck-bullet-ruck-double-compartment-18l": "goruck-bullet-ruck-double-compartment-18l",
  "goruck-bullet-ruck-laptop-16l": "goruck-bullet-ruck-laptop-16l",
  "goruck-gr0-x-pac-16l": "goruck-gr0-x-pac-16l",
  "goruck-gr1-21l": "goruck-gr1-21l",
  "goruck-gr1-26l": "goruck-gr1-26l",
  "goruck-gr2-26l": "goruck-gr2-26l",
  "goruck-gr2-34l": "goruck-gr2-34l",
  "goruck-gr2-40l": "goruck-gr2-40l",
  "goruck-gym-bag-38l": "goruck-gym-bag-38l",
  "peak-design-city-backpack-15l": "peak-design-city-backpack-15l",
  "peak-design-city-backpack-22l": "peak-design-city-backpack-22l",
  "peak-design-travel-backpack-2-in-1-40l": "peak-design-travel-backpack-2-in-1-40l",
  "peak-design-travel-backpack-20l": "peak-design-travel-backpack-20l",
  "peak-design-travel-backpack-30l": "peak-design-travel-backpack-30l",
  "peak-design-travel-backpack-45l": "peak-design-travel-backpack-45l",
  "peak-design-travel-duffel-35l": "peak-design-travel-duffel-35l",
  "peak-design-travel-duffel-50l": "peak-design-travel-duffel-50l",
  "peak-design-travel-duffel-65l": "peak-design-travel-duffel-65l",
  "peak-design-travel-duffel-80l": "peak-design-travel-duffel-80l",
  "bellroy-venture-sling-10l": "bellroy-venture-sling-10l",
  "bellroy-venture-sling-9l": "bellroy-venture-sling-9l",
  "bellroy-venture-sling-6l": "bellroy-venture-sling-6l",
  "bellroy-venture-hip-pack-1-5l": "bellroy-venture-hip-pack-1-5l",
  "bellroy-venture-ready-sling-4l": "bellroy-venture-ready-sling-4l",
  "bellroy-venture-ready-sling-2-5l": "bellroy-venture-ready-sling-2-5l",
  "bellroy-venture-travel-crossbody-3l": "bellroy-venture-travel-crossbody-3l",
  "bellroy-venture-messenger-16l": "bellroy-venture-messenger-16l",
  "bellroy-venture-messenger-22l": "bellroy-venture-messenger-22l",
  "peak-design-travel-duffelpack-65l": "peak-design-travel-duffelpack-65l",
  "peak-design-travel-weekender-25l": "peak-design-travel-weekender-25l",
  "troubadour-apex-backpack-4-0-22l": "troubadour-apex-backpack-4-0-22l",
  "troubadour-apex-slim-backpack-16l": "troubadour-apex-slim-backpack-16l",
  "troubadour-apex-travel-backpack-33l": "troubadour-apex-travel-backpack-33l",
  "bellroy-venture-ready-duffel-40l": "bellroy-venture-ready-duffel-40l",
  "bellroy-venture-ready-duffel-55l": "bellroy-venture-ready-duffel-55l",
  "bellroy-venture-grab-pack-27l": "bellroy-venture-grab-pack-27l",
  "bellroy-venture-hauler-pack-57l": "bellroy-venture-hauler-pack-57l",
  "bellroy-venture-travel-pack-26l": "bellroy-venture-travel-pack-26l",
  "bellroy-lite-travel-pack-30l": "bellroy-lite-travel-pack-30l",
  "bellroy-lite-travel-pack-38l": "bellroy-lite-travel-pack-38l",
  "bellroy-venture-ready-pack-26l": "bellroy-venture-ready-pack-26l",
  "orbitkey-daily-tote-16l": "daily-tote-16l",
  "orbitkey-daily-tote-21l": "daily-tote-21l",
  "thule-aion-sling-2l": "thule-aion-sling-2l",
  "thule-aion-duffel-35l": "thule-aion-duffel-35l",
  "thule-aion-travel-backpack-28l": "thule-aion-travel-backpack-28l",
  "thule-aion-travel-backpack-40l": "thule-aion-travel-backpack-40l",
  "tortuga-travel-backpack-34l": "tortuga-travel-backpack-34l",
  "tortuga-travel-backpack-40l": "tortuga-travel-backpack-40l",
  "aer-slim-pouch-2": "aer-slim-pouch-2",
  "aer-travel-kit-3": "aer-travel-kit-3",
  "aer-travel-kit-3-small": "aer-travel-kit-3-small",
  "alpaka-elements-tech-case-max": "alpaka-elements-tech-case-max",
  "alpaka-elements-tech-case-mini": "alpaka-elements-tech-case-mini",
  "pioneer-carry-panda-pack-xl": "pioneer-carry-panda-pack-xl",
  "pioneer-carry-threshold-pack": "pioneer-carry-threshold-pack",
  "pioneer-carry-duration-pack": "pioneer-carry-duration-pack",
  "pioneer-carry-savant-pack": "pioneer-carry-savant-pack",
  "peak-design-everyday-backpack-20l": "peak-design-everyday-backpack-20l",
  "peak-design-everyday-backpack-30l": "peak-design-everyday-backpack-30l",
  "peak-design-everyday-backpack-zip-15l": "peak-design-everyday-backpack-zip-15l",
  "peak-design-everyday-backpack-zip-20l": "peak-design-everyday-backpack-zip-20l",
  "peak-design-everyday-messenger-13l": "peak-design-everyday-messenger-13l",
  "peak-design-everyday-sling-3l": "peak-design-everyday-sling-3l",
  "peak-design-everyday-sling-6l": "peak-design-everyday-sling-6l",
  "peak-design-everyday-sling-10l": "peak-design-everyday-sling-10l",
  "peak-design-everyday-tote-15l": "peak-design-everyday-tote-15l",
  "peak-design-everyday-totepack-20l": "peak-design-everyday-totepack-20l",
  "peak-design-city-sling-2l": "peak-design-city-sling-2l",
  "able-carry-max-backpack-30l": "able-carry-max-backpack-30l",
  "able-carry-max-backpack-32l": "able-carry-max-backpack-32l",
  "bellroy-tech-kit": "bellroy-tech-kit",
  "bellroy-tech-kit-compact": "bellroy-tech-kit-compact",
  "bellroy-lite-tech-kit": "bellroy-lite-tech-kit",
  "bellroy-transit-sling-5l": "bellroy-transit-sling-5l",
  "bellroy-transit-workpack-20l": "bellroy-transit-workpack-20l",
  "bellroy-transit-workpack-26l": "bellroy-transit-workpack-26l",
  "bellroy-transit-workpack-pro-22l": "bellroy-transit-workpack-pro-22l",
  "bellroy-transit-workpack-pro-28l": "bellroy-transit-workpack-pro-28l",
  "bellroy-transit-travel-pack-pro": "bellroy-transit-travel-pack-pro",
  "bellroy-classic-messenger-6l": "bellroy-classic-messenger-6l",
  "bellroy-classic-messenger-13l": "bellroy-classic-messenger-13l",
  "bellroy-classic-messenger-gaming-edition-8l": "bellroy-classic-messenger-gaming-edition-8l",
  "thule-subterra-2-backpack-21l": "thule-subterra-2-backpack-21l",
  "thule-subterra-2-backpack-27l": "thule-subterra-2-backpack-27l",
  "thule-subterra-2-travel-backpack-26l": "thule-subterra-2-travel-backpack-26l",
  "thule-subterra-2-convertible-carry-on-40l": "thule-subterra-2-convertible-carry-on-40l",
  "alpaka-traverse-backpack-30l": "alpaka-traverse-backpack-30l",
  "alpaka-traverse-backpack-38l": "alpaka-traverse-backpack-38l",
  "minaal-crossbody-2-0": "minaal-crossbody-2-0",
  "tomtoc-aviator-t33-1-5l": "tomtoc-aviator-t33-1-5l",
  "tomtoc-aviator-t33-2-5l": "tomtoc-aviator-t33-2-5l",
  "tomtoc-aviator-t33-3-5l": "tomtoc-aviator-t33-3-5l",
  "tomtoc-aviator-t35-1-5l": "tomtoc-aviator-t35-1-5l",
  "tomtoc-aviator-t35-2-5l": "tomtoc-aviator-t35-2-5l",
  "tomtoc-aviator-t35-3-5l": "tomtoc-aviator-t35-3-5l",
  "tomtoc-aviator-t37-1-3l": "tomtoc-aviator-t37-1-3l",
  "tomtoc-urbanex-t77-22l": "tomtoc-urbanex-t77-22l",
  "tomtoc-urbanex-t77-26l": "tomtoc-urbanex-t77-26l",
  "patagonia-black-hole-duffel-100l": "patagonia-black-hole-duffel-100l",
  "patagonia-black-hole-duffel-40l": "patagonia-black-hole-duffel-40l",
  "patagonia-black-hole-duffel-55l": "patagonia-black-hole-duffel-55l",
  "patagonia-black-hole-duffel-70l": "patagonia-black-hole-duffel-70l",
  "patagonia-black-hole-micro-mlc-22l": "patagonia-black-hole-micro-mlc-22l",
  "patagonia-black-hole-mini-mlc-30l": "patagonia-black-hole-mini-mlc-30l",
  "patagonia-black-hole-mlc-45l": "patagonia-black-hole-mlc-45l",
  "patagonia-black-hole-pack-25l": "patagonia-black-hole-pack-25l",
  "patagonia-black-hole-pack-32l": "patagonia-black-hole-pack-32l",
  "codeofbell-annex-liner-ii": "codeofbell-annex-liner-ii",
  "cotopaxi-allpa-50l-adventure-travel-pack": "cotopaxi-allpa-50l-adventure-travel-pack",
  "db-weigh-lighter-helmet-bag-32l": "db-weigh-lighter-helmet-bag-32l",
  "matador-30l-packable-duffel": "matador-30l-packable-duffel",
  "matador-freefly-packable-duffle": "matador-freefly-packable-duffle",
  "matador-x-carryology-edx-ultra-messenger": "matador-x-carryology-edx-ultra-messenger",
  "piorama-delta": "piorama-delta",
  "piorama-delta#expanded": "piorama-delta-expanded",
  "osprey-daylite-13l": "osprey-daylite-13l",
  "osprey-daylite-carry-on-travel-pack-35l": "osprey-daylite-carry-on-travel-pack-35l",
  "osprey-daylite-carry-on-travel-pack-44l": "osprey-daylite-carry-on-travel-pack-44l",
  "osprey-daylite-duffel-30l": "osprey-daylite-duffel-30l",
  "osprey-daylite-duffel-45l": "osprey-daylite-duffel-45l",
  "osprey-daylite-duffel-60l": "osprey-daylite-duffel-60l",
  "osprey-daylite-expandable-travel-pack-26-6": "osprey-daylite-expandable-travel-pack-26-6",
  "osprey-daylite-plus-20l": "osprey-daylite-plus-20l",
  "osprey-daylite-sling": "osprey-daylite-sling",
  "osprey-fairview-40": "osprey-fairview-40",
  "osprey-fairview-70": "osprey-fairview-70",
  "osprey-farpoint-40": "osprey-farpoint-40",
  "osprey-farpoint-55": "osprey-farpoint-55",
  "osprey-farpoint-70": "osprey-farpoint-70",
  "osprey-sojourn-porter-30l": "osprey-sojourn-porter-30l",
  "osprey-sojourn-porter-46l": "osprey-sojourn-porter-46l",
  "osprey-sojourn-porter-65l": "osprey-sojourn-porter-65l",
  "osprey-transporter-expandable-travel-pack-26-6": "osprey-transporter-expandable-travel-pack-26-6",
  "osprey-transporter-travel-pack-36": "osprey-transporter-travel-pack-36",
  "osprey-transporter-travel-pack-44": "osprey-transporter-travel-pack-44",
  "piorama-adjustable-bag-a10": "piorama-adjustable-bag-a10",
  "piorama-adjustable-bag-a10#46 L": "piorama-adjustable-bag-a10-46l",
  "piorama-adjustable-bag-a10#62 L": "piorama-adjustable-bag-a10-62l",
  "piorama-adjustable-bag-a10#Backpack": "piorama-adjustable-bag-a10-backpack",
  "aer-day-pack-3": "aer-day-pack-3",
  "aer-duffel-pack-3": "aer-duffel-pack-3",
  "aer-fit-pack-3": "aer-fit-pack-3",
  "aer-flight-pack-3": "aer-flight-pack-3",
  "aer-go-duffel-2": "aer-go-duffel-2",
  "aer-go-tote-2": "aer-go-tote-2",
  "aer-pro-pack-24l": "aer-pro-pack-24l",
  "aer-slim-pack-2": "aer-slim-pack-2",
  "aer-tech-pack-3": "aer-tech-pack-3",
  "aer-travel-weekender": "aer-travel-weekender",
  "bellroy-tokyo-totepack-20l": "bellroy-tokyo-totepack-20l",
  "bellroy-tokyo-totepack-compact-14l": "bellroy-tokyo-totepack-compact-14l",
  "bellroy-tokyo-work-bag-20l": "bellroy-tokyo-work-bag-20l",
  "bellroy-tokyo-tote-15l": "bellroy-tokyo-tote-15l",
  "bellroy-tokyo-side-bag-1l": "bellroy-tokyo-side-bag-1l",
  "bellroy-classic-backpack-20l": "bellroy-classic-backpack-20l",
  "bellroy-classic-daypack-21l": "bellroy-classic-daypack-21l",
  "bellroy-classic-rolltop-26l": "bellroy-classic-rolltop-26l",
  "bellroy-classic-tote-16l": "bellroy-classic-tote-16l",
  "bellroy-classic-sling-3l": "bellroy-classic-sling-3l",
  "bellroy-classic-sling-5l": "bellroy-classic-sling-5l",
  "bellroy-classic-sling-7l": "bellroy-classic-sling-7l",
  "able-carry-daily-backpack-20l": "able-carry-daily-backpack-20l",
  "evergoods-civic-access-sling-2l": "evergoods-civic-access-sling-2l",
  "evergoods-mountain-hip-pack-3-5l": "evergoods-mountain-hip-pack-3-5l",
  "codeofbell-annex-case-ii": "codeofbell-annex-case-ii",
  "codeofbell-x-pod-ii": "codeofbell-x-pod-ii",
  "codeofbell-x-pak-evo": "codeofbell-x-pak-evo",
  "codeofbell-x-pak-sport": "codeofbell-x-pak-sport",
  "black-ember-forge-sb": "black-ember-forge-sb",
  "black-ember-forge-30": "black-ember-forge-30",
  "black-ember-forge-40": "black-ember-forge-40",
  "black-ember-citadel-r3-20": "black-ember-citadel-r3-20",
  "black-ember-citadel-r3-25": "black-ember-citadel-r3-25",
  "black-ember-citadel-h2-25l": "black-ember-citadel-h2-25l",
  "black-ember-grip-sling-06": "black-ember-grip-sling-06",
  "black-ember-grip-sling-09": "black-ember-grip-sling-09",
  "black-ember-grip-sling-12": "black-ember-grip-sling-12",
  "boundary-supply-errant-mkii-x-pac-20l": "boundary-supply-errant-mkii-x-pac-20l",
  "dsptch-cinch-tote-25l": "dsptch-cinch-tote-25l",
  "dsptch-corpsware-market-tote-20l": "dsptch-corpsware-market-tote-20l",
  "alpaka-bravo-backpack-23l": "alpaka-bravo-backpack-23l",
  "alpaka-bravo-brief-14": "alpaka-bravo-brief-14",
  "alpaka-bravo-brief-16": "alpaka-bravo-brief-16",
  "alpaka-bravo-sling-max-v2": "alpaka-bravo-sling-max-v2",
  "alpaka-bravo-tote-v2-12l": "alpaka-bravo-tote-v2-12l",
  "alpaka-bravo-tote-v2-14l": "alpaka-bravo-tote-v2-14l",
  "alpaka-bravo-totepack": "alpaka-bravo-totepack",
  "alpaka-flow-satchel-2l": "alpaka-flow-satchel-2l",
  "alpaka-flow-satchel-4l": "alpaka-flow-satchel-4l",
  "alpaka-flow-satchel-10l": "alpaka-flow-satchel-10l",
  "alpaka-flow-totepack": "alpaka-flow-totepack",
  "alpaka-metro-backpack-12l": "alpaka-metro-backpack-12l",
  "alpaka-metro-backpack-pro-v2": "alpaka-metro-backpack-pro-v2",
  "alpaka-metro-crossbody": "alpaka-metro-crossbody",
  "alpaka-metro-sling-v2": "alpaka-metro-sling-v2",
  "alpaka-metro-sling-max": "alpaka-metro-sling-max",
  "aer-tech-sling-3": "aer-tech-sling-3",
  "aer-cable-kit-3": "aer-cable-kit-3",
  "aer-pro-brief": "aer-pro-brief",
  "aer-tech-brief": "aer-tech-brief",
  "aer-gym-tote-2": "aer-gym-tote-2",
  "aer-simple-tote": "aer-simple-tote",
  "aer-simple-pouch": "aer-simple-pouch",
  "tomtoc-explorer-t21-10l": "tomtoc-explorer-t21-10l",
  "tomtoc-navigator-t24-7l": "tomtoc-navigator-t24-7l",
  "tomtoc-techpack-t73-x-pac-28l": "tomtoc-techpack-t73-x-pac-28l",
  "tomtoc-urbanex-t30-10l": "tomtoc-urbanex-t30-10l",
  "tomtoc-wander-t26-5-5l": "tomtoc-wander-t26-5-5l",
  "waterfield-shinjuku-laptop-backpack": "waterfield-shinjuku-laptop-backpack",
  "waterfield-shinjuku-sling": "waterfield-shinjuku-sling",
  "waterfield-tech-folio-backpack": "waterfield-tech-folio-backpack",
  "waterfield-traverse-sling": "waterfield-traverse-sling",
  "heimplanet-carry-essentials-commuter-pack-18l": "heimplanet-carry-essentials-commuter-pack-18l",
  "heimplanet-transit-line-daypack-24l": "heimplanet-transit-line-daypack-24l",
  "gossamer-gear-aero-jet": "gossamer-gear-aero-jet",
  "gossamer-gear-piku-sling": "gossamer-gear-piku-sling",
  "mystery-ranch-2-day-assault": "mystery-ranch-2-day-assault",
  "mystery-ranch-mission-rover-45": "mystery-ranch-mission-rover-45",
  "mystery-ranch-rip-ruck-15": "mystery-ranch-rip-ruck-15",
  "mystery-ranch-rip-ruck-32": "mystery-ranch-rip-ruck-32",
  "topo-designs-commuter-backpack-25l": "topo-designs-commuter-backpack-25l",
  "topo-designs-daypack-classic-21-6l": "topo-designs-daypack-classic-21-6l",
  "topo-designs-global-pro-backpack-24l": "topo-designs-global-pro-backpack-24l",
  "topo-designs-klettersack-25l": "topo-designs-klettersack-25l",
  "topo-designs-rover-pack-classic-20l": "topo-designs-rover-pack-classic-20l",
  "topo-designs-rover-pack-mini-10l": "topo-designs-rover-pack-mini-10l",
  "topo-designs-rover-pack-tech-24-3l": "topo-designs-rover-pack-tech-24-3l",
  "boundary-supply-arris-hauler-35l": "boundary-supply-arris-hauler-35l",
  "boundary-supply-rift-sling-4-5l": "boundary-supply-rift-sling-4-5l",
  "black-ember-kompak": "black-ember-kompak",
  "black-ember-tkx": "black-ember-tkx",
  "rework-outbound-travel-pack-30l": "rework-outbound-travel-pack-30l",
  "rework-toshi-sling-2-5l-v2": "rework-toshi-sling-2-5l-v2",
  "rework-toshi-sling-5l-v2": "rework-toshi-sling-5l-v2",
  "moment-everything-backpack-17l": "moment-everything-backpack-17l",
  "moment-everything-travel-pack-28l": "moment-everything-travel-pack-28l",
  "fyro-citta-backpack-18l": "fyro-citta-backpack-18l",
  "bagsmart-blast-38l": "bagsmart-blast-38l",
  "bagsmart-blast-pro-40l": "bagsmart-blast-pro-40l",
  "mission-workshop-spar-ultra-8l": "mission-workshop-spar-ultra-8l",
  "tortuga-expandable-backpack": "tortuga-expandable-backpack",
  "tortuga-travel-backpack-lite-40l": "tortuga-travel-backpack-lite-40l",
  "able-carry-core-sling-mini": "able-carry-core-sling-mini",
  "arcteryx-verro-20-backpack": "arcteryx-verro-20-backpack",
  "ctactical-ct5-neo-sling": "ctactical-ct5-neo-sling",
  "evergoods-civic-access-sling-1l": "evergoods-civic-access-sling-1l",
  "evergoods-element-weathershed-22l": "evergoods-element-weathershed-22l",
  "orbitkey-urban-sling-mini-2l": "orbitkey-urban-sling-mini-2l",
  "osprey-transporter-roll-top-pack-30l": "osprey-transporter-roll-top-pack-30l",
  "patagonia-atom-sling-8l": "patagonia-atom-sling-8l",
  "mission-workshop-rhake-ls": "mission-workshop-rhake-ls",
  "tom-bihn-side-hustle": "tom-bihn-side-hustle",
  "tom-bihn-side-effect": "tom-bihn-side-effect",
  "tom-bihn-synik-22": "tom-bihn-synik-22",
  "tom-bihn-synik-26": "tom-bihn-synik-26",
  "tom-bihn-synapse-25": "tom-bihn-synapse-25",
  "tom-bihn-pilot": "tom-bihn-pilot",
  "tom-bihn-techonaut-45": "tom-bihn-techonaut-45",
  "tom-bihn-aeronaut-30": "tom-bihn-aeronaut-30",
  "tom-bihn-smart-alec-2": "tom-bihn-smart-alec-2",
  "fjallraven-raven-20": "fjallraven-raven-20",
  "fjallraven-raven-28": "fjallraven-raven-28",
  "fjallraven-skule-28": "fjallraven-skule-28",
  "fjallraven-farden-carry-on-pack-42": "fjallraven-farden-carry-on-pack-42",
  "dsptch-ruckpack": "dsptch-ruckpack",
  "dsptch-gym-work-pack-ballistic-nylon": "dsptch-gym-work-pack-ballistic-nylon",
  "dsptch-mono-sling": "dsptch-mono-sling",
  "dsptch-rollpack-rnd-edition": "dsptch-rollpack-rnd-edition",
  "dsptch-slingpack-small": "dsptch-slingpack-small",
  "pioneer-carry-safari-sling": "pioneer-carry-safari-sling",
  "pioneer-carry-commuter-zip-wallet": "pioneer-carry-commuter-zip-wallet",
  "pioneer-carry-global-pouch": "pioneer-carry-global-pouch",
  "pioneer-carry-global-pouch#pioneer-carry-global-pouch-raide": "pioneer-carry-global-pouch-raide",
  "heimplanet-transit-line-travel-pack-28l": "heimplanet-transit-line-travel-pack-28l",
  "bellroy-lite-sling-7l": "bellroy-lite-sling-7l",
  "bellroy-lite-sling-mini-4l": "bellroy-lite-sling-mini-4l",
  "evergoods-transit-duffel-35l": "evergoods-transit-duffel-35l",
  "evergoods-transit-duffel-25l": "evergoods-transit-duffel-25l",
  "able-carry-core-sling": "able-carry-core-sling",
  "matador-45l-global-travel-pack": "matador-45l-global-travel-pack",
  "tortuga-daypack-pro": "tortuga-daypack-pro",
  "tortuga-daily-carry-pro": "tortuga-daily-carry-pro",
  "matador-35l-global-travel-pack": "matador-35l-global-travel-pack",
  "peak-design-outdoor-backpack-18l": "peak-design-outdoor-backpack-18l",
  "peak-design-outdoor-backpack-25l": "peak-design-outdoor-backpack-25l",
  "peak-design-outdoor-backpack-45l": "peak-design-outdoor-backpack-45l",
  "bellroy-lite-daypack-20l": "bellroy-lite-daypack-20l",
  "bellroy-lite-ready-pack-18l": "bellroy-lite-ready-pack-18l",
  "nomatic-system-travel-backpack-31l": "nomatic-system-travel-backpack-31l",
  "goruck-gr3-45l": "goruck-gr3-45l",
  "alpaka-elements-backpack-pro-24l": "alpaka-elements-backpack-pro-24l",
  "evergoods-civic-daily-tote-24l": "evergoods-civic-daily-tote-24l",
  "topo-designs-global-travel-bag-30l": "topo-designs-global-travel-bag-30l",
  "peak-design-outdoor-sling-7l": "peak-design-outdoor-sling-7l",
  "peak-design-outdoor-sling-4l": "peak-design-outdoor-sling-4l",
  "peak-design-outdoor-sling-2l": "peak-design-outdoor-sling-2l",
  "alpaka-essential-backpack-16l": "alpaka-essential-backpack-16l",
  "alpaka-essential-backpack-pro-22l": "alpaka-essential-backpack-pro-22l",
  "tom-bihn-bixi": "tom-bihn-bixi",
  "tom-bihn-luminary-15": "tom-bihn-luminary-15",
  "aer-travel-pack-4-remix": "aer-travel-pack-4-remix",
  "six-moon-designs-all-day-carry-v2-35l": "six-moon-designs-all-day-carry-v2-35l",
  "six-moon-designs-all-day-carry-v2-45l": "six-moon-designs-all-day-carry-v2-45l",
  "tomtoc-light-t12-accessory-pouch-1l": "tomtoc-light-t12-accessory-pouch-1l",
  "tomtoc-light-t12-accessory-pouch-1-8l": "tomtoc-light-t12-accessory-pouch-1-8l",
  "tomtoc-terra-a27-portable-pouch": "tomtoc-terra-a27-portable-pouch",
  "tomtoc-navigator-t66-liteway-28l": "tomtoc-navigator-t66-liteway-28l",
  "tomtoc-navigator-t66-liteway-40l": "tomtoc-navigator-t66-liteway-40l",
  "tomtoc-navigator-t67-38l": "tomtoc-navigator-t67-38l",
  "bagsmart-blast-4-5l-hanging-toiletry-bag": "bagsmart-blast-4-5l-hanging-toiletry-bag",
  "bagsmart-faro-29l": "bagsmart-faro-29l",
  "bagsmart-blast-28l": "bagsmart-blast-28l",
  "bagsmart-faro-light-backpack-0-5": "bagsmart-faro-light-backpack-0-5",
  "nomatic-system-travel-backpack-41l": "nomatic-system-travel-backpack-41l",
  "nomatic-system-hybrid-sling-3l": "nomatic-system-hybrid-sling-3l",
  "nomatic-travel-duffel-bag-40l": "nomatic-travel-duffel-bag-40l",
  "nomatic-travel-pouch-0-4l": "nomatic-travel-pouch-0-4l",
  "pioneer-carry-global-pouch-xl": "pioneer-carry-global-pouch-xl",
};

/** Required unless `BODY_CENTRES` declares one absent (`absentViews`). */
export const VIEWS = ["front", "side"] as const;
/** Additional views (`iso` is ¾). */
export const EXTRA_VIEWS = ["back", "iso"] as const;
export type View = (typeof VIEWS)[number] | (typeof EXTRA_VIEWS)[number];

export const OPEN_VIEWS = ["open", "open-2", "open-3"] as const;

/** The drawing's path in the repository and in the site, which are the same (the gate's drawing row). */
export const drawingFile = (code: string, view: View | "packed" | (typeof OPEN_VIEWS)[number]): string =>
  `drawings/${code}/sketch/${code}-sketch-${view}.svg`;

/** A drawing in the frame the page gives it, trimmed to its ink by the build. */
export interface Drawing {
  src: string;
  width: number;
  height: number;
  /** How much taller than its height line this view is drawn, so that its body is as tall as the line (D325). */
  scale?: number;
  /** What hangs under the body's base (straps, feet), in frame units. Absent for a tilted bag or an unmeasured view. */
  below?: number;
  /** How far the body's middle is from the frame's left edge, in frame units. Absent for a ¾ view. */
  middle?: number;
  /** A front's body width over its body height, from `BODY_EDGES`. Only on a bag wider than tall. */
  aspect?: number;
  /** A ¾ view's row in `ISO_SHARES`. */
  share?: number;
  /** A ¾ view's row in `ISO_BODY_LENGTHS`. */
  body?: number;
  /** A view of a bag drawn at an angle, whose lines run along the bag's own axes. Absent for a level or unmeasured bag. */
  tilt?: Tilt;
}

/**
 * Where a tilted bag's body sits, seen level with its long edge: `base` its lower edge and `middle` its middle, each from
 * the image's middle as a share of the image's height. `span` is its longest published width over its height.
 */
export interface Tilt {
  readonly angle: number;
  readonly base: number;
  readonly middle: number;
  readonly span: number;
}

/** A drawing's viewBox, its four numbers as its root `<svg>` gives them. */
export type ViewBox = readonly [minX: number, minY: number, width: number, height: number];

/**
 * A bag's body in one view: `[top, bottom, viewBox]`, the top and bottom in units down from the top of that view's
 * viewBox, and the whole viewBox they were measured on. A redraw that changes any of its four numbers (a taller frame,
 * or artwork moved inside it, which shifts the origin) must be measured again.
 *
 * A bag drawn at an angle also gives the `angle` of its long edge, in degrees clockwise from level (-90 to 90). Its top,
 * its bottom and its `BODY_CENTRES` middle are then measured with the drawing turned level about the viewBox's middle.
 */
export type BodyBox = readonly [top: number, bottom: number, viewBox: ViewBox, angle?: number];
type LevelBox = readonly [top: number, bottom: number, viewBox: ViewBox];
/** A bag's boxes: only its front and back can be drawn at an angle. */
export type BodyBoxes = { front?: BodyBox; side?: LevelBox; back?: BodyBox; iso?: LevelBox };

/**
 * Where the main body of the bag sits in each front, side and back view, measured on 29 Nov 2026 (brief 36) from 2x
 * renders of the committed drawings: the shell's top edge (grab handles, top straps, shoulder-strap yokes and zip-pull
 * bumps left out) to the base's lowest edge (feet loops, hanging shoulder straps, buckles and hip belts left out). The
 * ¾ views have no box: drawn in perspective, their body cannot be measured against the side view's, and a box on one
 * stops the build. Each box carries the whole viewBox of the drawing it was measured on (the heights recorded on 29 Nov;
 * the four numbers read from the same files on 30 Nov; a redrawn bag's boxes are measured again on its new drawings),
 * and the build stops when a drawing's viewBox no longer matches. The drawings themselves are the owner's and are not
 * edited.
 */
export const BODY_BOXES: Readonly<Record<string, BodyBoxes>> = {
  "carryology-essentials-sling": {
    front: [14.5, 763.5, [0, 0, 1552, 776]],
    side: [13.5, 1137, [0, 0, 864, 1152]],
    back: [14.5, 759, [0, 0, 1514, 770]],
  },
  "pioneer-carry-a4u-sling-2-0": {
    front: [24, 547, [77, 156, 1042, 559]],
    side: [12.5, 541.5, [1631, 1048, 244, 554]],
    back: [267, 796, [111, 795, 983, 808]],
  },
  "aer-day-sling-4-max-ultra": {
    front: [61, 644, [144, 45, 919, 656]],
    side: [51, 642, [1507, 960, 578, 693]],
    back: [58, 643, [41, 959, 1122, 696]],
  },
  "able-carry-core-sling-plus": {
    front: [13, 932, [0, 0, 1354, 944]],
    side: [13, 914, [0, 0, 474, 926]],
    back: [13.5, 807, [0, 0, 1364, 821]],
  },
  "rework-toshi-sling-6l-v2": {
    front: [13, 833.5, [0, 0, 1306, 858]],
    side: [12.5, 835, [0, 0, 512, 848]],
    back: [13.5, 783.5, [0, 0, 1262, 806]],
  },
  "able-carry-daybreaker-2": {
    side: [14, 1018, [0, 0, 500, 1122]],
    front: [13, 1020, [0, 0, 612, 1032]],
    back: [14, 1024, [0, 0, 778, 1120]],
  },
  "able-carry-max-edc": {
    side: [44, 1031, [0, 0, 668, 1046]],
    front: [63, 1070, [0, 0, 716, 1084]],
    back: [12, 1020, [0, 0, 876, 1032]],
  },
  "able-carry-daily-plus-21l": {
    front: [165, 2446, [0, -2, 1628, 2590]],
    back: [161.5, 2412, [22, 17, 1839, 2555]],
    side: [158.5, 2360.5, [0, 0, 1542, 2500]],
  },
  "able-carry-thirteen-daybag-13l": {
    front: [214, 2417, [0, -17, 1729, 2621]],
    back: [121.5, 2133.5, [0, 60, 1743, 2394]],
    side: [212.5, 2397.5, [0, -70, 2002, 2600]],
  },
  "alpaka-momentum-duffel": {
    front: [35.4, 396.2, [105, 19, 792, 408]],
    side: [347.8, 808.8, [397, 208, 417, 821]],
    back: [36.8, 435.2, [99, 20, 816, 447]],
  },
  "alpaka-momentum-sling": {
    front: [9.8, 292.5, [182, 350, 638, 302]],
    side: [10.5, 500.3, [342, 282, 303, 511]],
    back: [10.8, 294.3, [185, 351, 660, 305]],
  },
  "alpaka-pivot-backpack-18l": {
    side: [87.5, 1091.5, [0, 0, 498, 1113]],
    front: [20, 1031.5, [0, 0, 718, 1044]],
    back: [103.5, 1107, [0, 0, 737, 1132]],
  },
  "alpaka-pivot-duffel-28l": {
    side: [19.5, 555.5, [0, 0, 526, 567]],
    front: [22.5, 550, [0, 0, 1100, 561]],
    back: [31, 554, [0, 0, 1134, 566]],
  },
  "alpaka-pivot-tote-28l": {
    side: [20, 1023.5, [0, 0, 718, 1044]],
    front: [26, 1029.5, [0, 0, 892, 1050]],
    back: [38, 1041, [0, 0, 897, 1062]],
  },
  cicada: {
    side: [57, 1002, [980, 1234, 782, 1032]],
    front: [56.5, 921, [43, 108, 722, 934]],
    back: [64.5, 1008, [43, 1196, 850, 1073]],
  },
  cp2: {
    side: [101, 1177.5, [1353, 1357, 819, 1188]],
    front: [84.5, 1159.5, [215, 97, 840, 1172]],
    back: [100.5, 1178, [209, 1356, 854, 1190]],
  },
  cpp2: {
    side: [59, 905.5, [1472, 1319, 710, 930]],
    front: [62, 934, [388, 227, 644, 966]],
    back: [65, 946, [325, 1287, 768, 964]],
  },
  "cpp2-20": {
    side: [40.5, 931, [1451, 1240, 706, 953]],
    front: [42.5, 929.5, [267, 129, 668, 949]],
    back: [57, 941, [256, 1224, 684, 964]],
  },
  ct15l: {
    side: [83.5, 981.5, [1548, 1285, 593, 993]],
    front: [75, 997, [363, 178, 693, 1009]],
    back: [74.5, 985.5, [369, 1280, 675, 1027]],
  },
  ct15p: {
    side: [83, 981.5, [1533, 1285, 608, 994]],
    front: [75, 997, [364, 178, 692, 1009]],
    back: [74, 986, [370, 1280, 674, 1027]],
  },
  ct21l: {
    side: [77, 981.5, [1559, 1282, 599, 994]],
    front: [73, 956.5, [347, 215, 693, 968]],
    back: [67.5, 963.5, [336, 1297, 698, 1018]],
  },
  ct21p: {
    side: [82, 996, [1473, 1246, 638, 1010]],
    front: [70.5, 1017, [273, 134, 742, 1029]],
    back: [76, 1003.5, [265, 1231, 749, 1062]],
  },
  ctb26: {
    side: [22, 909.5, [1462, 207, 681, 962]],
    front: [28.5, 972, [1450, 1302, 697, 1001]],
    back: [31, 961, [317, 1304, 772, 1011]],
  },
  dfly: {
    side: [13.5, 886.5, [1483, 247, 691, 927]],
    front: [20.5, 994, [317, 164, 690, 1002]],
    back: [98, 879, [416, 1365, 600, 961]],
  },
  dfly36: {
    side: [57.5, 1652, [2477, 2232, 995, 1682]],
    front: [57, 1659.5, [566, 156, 1086, 1690]],
    back: [35.5, 1636.5, [518, 2197, 1184, 1792]],
  },
  dpx10: {
    side: [106, 905, [1543, 1394, 605, 917]],
    front: [90, 896, [350, 136, 487, 908]],
    back: [84, 884, [321, 1414, 539, 927]],
  },
  edx: {
    side: [62, 1306, [117, 1670, 961, 1340]],
    front: [69.5, 1269, [132, 213, 910, 1303]],
    back: [34, 1257.5, [1349, 1674, 907, 1389]],
  },
  "matador-18l-personal-item-travel-pack": {
    side: [66, 999, [1393, 1356, 663, 1011]],
    front: [84, 1010, [206, 48, 796, 1047]],
    back: [90, 1016, [160, 1334, 878, 1112]],
  },
  "matador-x-pack-hacker-refraction-pro-packable-backpack": {
    side: [12, 1268, [1356, 1708, 747, 1366]],
    front: [13, 1284, [125, 130, 994, 1296]],
    back: [97, 1369, [178, 1625, 822, 1477]],
  },
  "mission-workshop-meridian-ls": {
    side: [20.5, 1027, [0, 0, 916, 1079]],
    front: [19.5, 1025, [0, 0, 768, 1043]],
    back: [19, 1026, [0, 0, 834, 1086]],
  },
  mmtm: {
    side: [155, 2272, [2121, 2418, 1254, 2300]],
    front: [157, 2258, [222, 91, 1444, 2285]],
    back: [200, 2272, [166, 2418, 1554, 2300]],
  },
  "mokobara-briefcase": {
    front: [147.8, 689.2, [18, 18, 772, 704]],
    side: [153.8, 767.6, [20, 17, 311, 782]],
    back: [141, 679.2, [37, 18, 759, 693]],
  },
  "tomtoc-explorer-t21-s": {
    front: [22.6, 278.6, [65, 267, 674, 292]],
    side: [46.4, 624.6, [150, 89, 597, 641]],
    back: [39.8, 275.2, [35, 251, 655, 385]],
  },
  "scarters-terminal-backpack-t2": {
    front: [70.4, 610.8, [192, 134, 510, 638]],
    side: [157, 1305.2, [-34, 0, 864, 1350]],
    back: [76.8, 604.2, [198, 138, 516, 632]],
  },
  "scarters-terminal-backpack": {
    side: [78.5, 1060.5, [1483, 1357, 632, 1087]],
    front: [91, 1073, [198, 74, 804, 1086]],
    back: [88.5, 1028.5, [162, 1364, 874, 1090]],
  },
  slite: {
    side: [34.5, 897.5, [1385, 1276, 717, 898]],
    front: [47.5, 1091.5, [257, 87, 782, 1092]],
    back: [41, 1086, [274, 1078, 764, 1087]],
  },
  slited: {
    side: [68, 1099.5, [1334, 1213, 900, 1108]],
    front: [70.5, 1096.5, [290, -9, 761, 1121]],
    back: [47.5, 1003, [311, 1217, 744, 1078]],
  },
  toshi20: {
    side: [46, 1056, [1380, 1312, 837, 1068]],
    front: [66, 1090, [210, 44, 774, 1102]],
    back: [64, 1086, [213, 1281, 771, 1099]],
  },
  tp4: {
    side: [55, 1013.5, [1442, 1242, 739, 1034]],
    front: [44, 984, [302, 186, 706, 996]],
    back: [54.5, 997, [296, 1261, 719, 1009]],
  },
  "tp4-35": {
    side: [33, 1219.5, [1353, 1452, 865, 1242]],
    front: [30, 1221, [179, 93, 870, 1235]],
    back: [46.5, 1249.5, [175, 1423, 875, 1265]],
  },
  wlh30: {
    side: [13, 1012, [1451, 1248, 730, 1024]],
    front: [11.5, 1017, [322, 158, 677, 1028]],
    back: [9.5, 1013.5, [289, 1278, 749, 1024]],
  },
  levo36: {
    front: [47.5, 604.0, [683, 48, 455, 630]],
    side: [44.0, 583.0, [1328, 699, 420, 613]],
    back: [41.5, 589.5, [665, 699, 470, 603]],
  },
  "pioneer-carry-panda-pack": {
    front: [82.0, 1030.5, [193, 52, 813, 1043]],
    side: [73.0, 1019.5, [1464, 1229, 671, 1033]],
    back: [83.0, 1029.5, [164, 1219, 873, 1042]],
  },
  "boundary-supply-errant-pro-x-pac-30l": {
    front: [71.0, 1017.0, [0, 0, 728, 1030]],
    side: [49.0, 1021.0, [0, 0, 714, 1052]],
    back: [61.0, 1027.0, [0, 0, 706, 1056]],
  },
  ao25v2: {
    front: [73, 892, [290, 130, 635, 904]],
    side: [30.0, 855.0, [1406, 1211, 772, 887]],
    back: [20.0, 837.0, [230, 0, 584, 850]],
  },
  "matador-24l-adventure-pack": {
    front: [49.0, 1021.0, [251, 84, 734, 1043]],
    side: [20.0, 991.0, [1414, 1211, 676, 1075]],
    back: [42.0, 1035.5, [278, 1168, 666, 1047]],
  },
  toshi25: {
    front: [29.0, 1819.0, [486, 184, 1291, 1848]],
    side: [42.0, 1752.0, [2467, 2180, 1255, 1785]],
    back: [78.0, 1777.0, [502, 2156, 1260, 1806]],
  },
  "fyro-tenax-22l": {
    front: [42.0, 1049.5, [0, 0, 780, 1062]],
    side: [12.5, 1023.0, [0, 0, 740, 1046]],
    back: [12.5, 1017.0, [0, 0, 768, 1052]],
  },
  ao25: {
    front: [61.5, 791.5, [-8, -8, 560, 800]],
    side: [36, 791.5, [-8, -8, 519, 800]],
    back: [39, 703, [-8, -8, 548, 796]],
  },
  "fyro-citta-sling-1l": {
    front: [36, 501, [46, 96, 1107, 513]],
    side: [8, 660, [-8, -8, 378, 746]],
    back: [27, 495.5, [45, 704, 1212, 613]],
  },
  "fyro-citta-sling-3l": {
    front: [14, 533.5, [123, 113, 1091, 584]],
    side: [13.5, 532.5, [1703, 782, 334, 590]],
    back: [8, 586.5, [-8, -8, 1361, 721]],
  },
  "aer-sling-bag-3": {
    front: [91, 619, [-8, -8, 383, 627]],
    side: [103, 629.5, [-8, -8, 426, 638]],
    back: [120, 645.5, [-8, -8, 418, 654]],
  },
  "moment-everything-sling-4l": {
    front: [22, 602, [0, 0, 1438, 621]],
    side: [46.5, 627, [0, 0, 482, 668]],
    back: [21.5, 577.5, [0, 0, 1152, 620]],
  },
  "evergoods-civic-access-pouch-0-5l": {
    front: [30, 2468, [0, 0, 10129, 2500]],
    back: [56.5, 2377, [0, 0, 8624, 2500]],
  },
  "evergoods-civic-access-pouch-1l": {
    front: [19.5, 2481, [0, 0, 4528, 2500]],
    back: [17, 2485.5, [0, 0, 3604, 2500]],
  },
  "evergoods-civic-access-pouch-2l": {
    front: [19, 2482.5, [0, 0, 4276, 2500]],
    back: [19.5, 2483, [0, 0, 3896, 2500]],
  },
  "alpaka-flight-pouch": {
    front: [77.5, 2422.5, [0, 0, 5411, 2500]],
    back: [78.5, 2423, [0, 0, 5501, 2500]],
  },
  "alpaka-flight-pouch-pro": {
    front: [64.5, 2434, [0, 0, 4623, 2500]],
    back: [67.5, 2431, [0, 0, 4724, 2500]],
  },
  chz22: {
    front: [70, 2430, [0, 0, 1551, 2500]],
    side: [32.5, 2451.5, [0, 0, 1844, 2500]],
    back: [77.5, 2293.5, [0, 0, 1442, 2500]],
  },
  chz26: {
    front: [70, 2430, [0, 0, 1563, 2500]],
    side: [32.5, 2456.5, [0, 0, 2009, 2500]],
    back: [77.5, 2206.5, [0, 0, 1942, 2500]],
  },
  ctb20: {
    front: [67, 2311, [0, 0, 1690, 2500]],
    side: [46, 2418, [0, 0, 2104, 2500]],
    back: [69.5, 2248, [0, 0, 1641, 2500]],
  },
  ctb35: {
    front: [120, 2419.5, [0, 0, 1609, 2500]],
    side: [42.5, 2471, [0, 0, 1961, 2500]],
    back: [66, 2364, [0, 0, 2168, 2500]],
  },
  cpl16: {
    front: [43.5, 2317, [0, 0, 1786, 2500]],
    side: [31.5, 2277, [0, 0, 1825, 2500]],
    back: [41, 2369.5, [0, 0, 1803, 2500]],
  },
  cpl24: {
    front: [43.5, 2459, [0, 0, 2013, 2500]],
    side: [25.5, 2433, [0, 0, 1858, 2500]],
    back: [23, 2319.5, [0, 0, 1638, 2500]],
  },
  mpl22: {
    front: [8, 2372, [0, 0, 1478, 2500]],
    side: [9, 2461, [0, 0, 1921, 2500]],
    back: [7.5, 2335.5, [0, 0, 1396, 2500]],
  },
  "alpaka-flight-sling-1l": {
    front: [49.5, 2453.5, [0, 0, 3819, 2500]],
    back: [51.5, 2454, [0, 0, 3854, 2500]],
  },
  "alpaka-flight-sling-2l": {
    front: [45.5, 2456, [0, 0, 3827, 2500]],
    back: [43, 2458.5, [0, 0, 3926, 2500]],
  },
  "alpaka-flight-tote-l": {
    front: [1086, 2471, [0, 0, 1758, 2500]],
    back: [1039, 2469.5, [0, 0, 1777, 2500]],
  },
  "alpaka-flight-tote-m": {
    front: [1110, 2468.5, [0, 0, 1755, 2500]],
    back: [1110, 2470, [0, 0, 1706, 2500]],
  },
  "niid-neo-n1l": {
    front: [141, 2358.5, [0, 0, 5021, 2500]],
    back: [134.5, 2343, [0, 0, 4928, 2500]],
  },
  "niid-neo-n2": {
    front: [135, 2368, [0, 0, 4239, 2500]],
    back: [128.5, 2359, [0, 0, 4164, 2500]],
    side: [135, 2368.5, [0, 0, 2088, 2500]],
  },
  "alpaka-flight-satchel": {
    front: [170, 2429.5, [0, 0, 3680, 2500]],
    back: [214, 2445.5, [0, 0, 4054, 2500]],
  },
  "alpaka-flight-sling-pro-2-5l": {
    front: [63.5, 2436, [0, 0, 3877, 2500]],
    back: [64, 2433, [0, 0, 3938, 2500]],
  },
  "aer-day-sling-4": {
    front: [179, 2405.5, [0, 0, 3861, 2500]],
    back: [85, 2205.5, [0, 0, 5410, 2500]],
    side: [212, 2405.5, [0, 0, 2101, 2500]],
  },
  "aer-pro-sling": {
    front: [191, 2405.5, [0, 0, 3840, 2500]],
    back: [139, 2106, [0, 0, 3387, 2500]],
    side: [207, 2405.5, [0, 0, 2693, 2500]],
  },
  "aer-city-sling-3": {
    front: [294, 2185.5, [0, 0, 6726, 2500]],
    back: [294, 2122, [0, 0, 7155, 2500]],
  },
  "aer-travel-sling-2": {
    front: [174, 2440.5, [0, 0, 3993, 2500]],
    back: [191, 2455, [0, 0, 3685, 2500]],
  },
  "aer-street-sling": {
    front: [256, 2428, [0, 0, 1904, 2500]],
    back: [265, 2469.5, [0, 0, 1907, 2500]],
    side: [281, 2471, [0, 0, 1397, 2500]],
  },
  "aer-go-sling-2": {
    front: [262, 2469.5, [0, 0, 4228, 2500]],
    back: [184, 2201, [0, 0, 6168, 2500]],
  },
  "aer-go-pack-2": {
    front: [94, 2469, [0, 0, 1792, 2500]],
    back: [108, 2469.5, [0, 0, 2086, 2500]],
    side: [95, 2469.5, [0, 0, 1534, 2500]],
  },
  "db-weigh-lighter-backpack-25l": {
    front: [33, 2468, [0, 0, 1290, 2500]],
    back: [33.5, 2313, [0, 0, 1580, 2500]],
    side: [31.5, 2403, [0, 0, 1121, 2500]],
  },
  "db-weigh-lighter-sling-10l": {
    front: [555, 2454, [0, 0, 3851, 2500]],
    back: [287, 2418, [0, 0, 4199, 2500]],
    side: [200, 2254, [0, 0, 1736, 2500]],
  },
  "db-weigh-lighter-split-duffel-70l": {
    front: [95.5, 2462.5, [0, 0, 1621, 2500]],
    back: [101, 2466.5, [0, 0, 1608, 2500]],
  },
  "dsptch-unit-sling-bag": {
    front: [1159, 2320, [0, 0, 2009, 2500], 53],
    back: [1254, 2428.5, [0, 0, 2230, 2500], -54],
  },
  "dsptch-unit-shoulder-bag": {
    front: [652.5, 2454.5, [0, 0, 2906, 2500]],
    back: [1131.5, 2468, [0, 0, 1994, 2500]],
  },
  "cotopaxi-allpa-28l-travel-pack": {
    front: [228.5, 2177.5, [0, 104, 1388, 2292]],
    back: [80, 2043.5, [0, 104, 1601, 2292]],
    side: [145, 2097.5, [0, 104, 1980, 2292]],
  },
  "cotopaxi-allpa-35l-travel-pack": {
    front: [169.5, 2120.5, [0, 108, 1464, 2284]],
    back: [42, 1987.5, [0, 108, 1623, 2284]],
    side: [169.5, 2115, [0, 108, 1677, 2284]],
  },
  "cotopaxi-allpa-42l-travel-pack": {
    front: [100.5, 2053.5, [0, 179, 1592, 2140]],
    back: [24, 1928, [0, 179, 1636, 2140]],
  },
  "cotopaxi-allpa-18l-daypack": {
    front: [280.4, 2430.4, [0, 0, 1486, 2500]],
    back: [188, 2338, [0, 0, 1571, 2500]],
    side: [175, 2325, [0, 0, 1299, 2500]],
  },
  "cotopaxi-allpa-26l-daypack": {
    front: [245.7, 2395.7, [0, 0, 1382, 2500]],
    back: [216.6, 2366.6, [0, 0, 1616, 2500]],
    side: [226.4, 2376.4, [0, 0, 1614, 2500]],
  },
  "cotopaxi-allpa-30l-gear-hauler-tote": {
    front: [1079.7, 2454.7, [0, 0, 2014, 2500]],
    back: [128.7, 1503.7, [0, 951, 1927, 1549]],
  },
  "cotopaxi-allpa-60l-gear-hauler-tote": {
    front: [919.7, 2419.7, [0, 0, 2249, 2500]],
  },
  "goruck-bullet-ruck-classic-15l": {
    front: [76, 2470, [0, 0, 1689, 2500]],
    side: [96, 2476, [0, 0, 1307, 2500]],
    back: [122, 2516, [0, 0, 1734, 2564]],
  },
  "goruck-bullet-ruck-double-compartment-18l": {
    front: [94, 2474, [0, 0, 1656, 2500]],
    side: [104, 2480, [0, 0, 1631, 2500]],
    back: [98, 2478, [0, 0, 1803, 2530]],
  },
  "goruck-bullet-ruck-laptop-16l": {
    front: [74, 2460, [0, 0, 1649, 2500]],
    side: [70, 2472, [0, 0, 1417, 2500]],
    back: [74, 2460, [0, 0, 1650, 2500]],
  },
  "goruck-gr0-x-pac-16l": {
    front: [138, 2456, [0, 0, 1930, 2500]],
    side: [154, 2444, [0, 0, 1281, 2500]],
    back: [138, 2456, [0, 0, 2026, 2530]],
  },
  "goruck-gr1-21l": {
    front: [60, 2468, [0, 0, 1730, 2500]],
    side: [68, 2480, [0, 0, 1379, 2500]],
    back: [90, 2498, [0, 0, 1933, 2538]],
  },
  "goruck-gr1-26l": {
    front: [80, 2454, [0, 0, 1675, 2500]],
    side: [106, 2464, [0, 0, 1332, 2500]],
    back: [101, 2475, [0, 0, 1930, 2521]],
  },
  "goruck-gr2-26l": {
    front: [82, 2484, [0, 0, 1842, 2500]],
    side: [74, 2480, [0, 0, 2015, 2500]],
    back: [106, 2508, [0, 0, 1998, 2575]],
  },
  "goruck-gr2-34l": {
    front: [80, 2474, [0, 0, 1656, 2500]],
    side: [84, 2480, [0, 0, 1709, 2500]],
    back: [104, 2498, [0, 0, 1942, 2574]],
  },
  "goruck-gr2-40l": {
    front: [85, 2470, [0, 0, 1548, 2500]],
    side: [74, 2468, [0, 0, 1469, 2500]],
    back: [85, 2470, [0, 0, 1580, 2500]],
  },
  "goruck-gym-bag-38l": {
    front: [308, 2368, [0, 0, 4680, 2500]],
    side: [68, 2442, [0, 0, 2542, 2500]],
  },
  "peak-design-city-backpack-15l": {
    front: [138, 2362, [0, 0, 1624, 2500]],
    back: [138, 2362, [0, 0, 1897, 2500]],
    side: [138, 2362, [0, 0, 1575, 2500]],
  },
  "peak-design-city-backpack-22l": {
    front: [138, 2362, [0, 0, 1542, 2500]],
    back: [138, 2362, [0, 0, 1686, 2500]],
    side: [138, 2362, [0, 0, 1333, 2500]],
  },
  "peak-design-travel-backpack-2-in-1-40l": {
    front: [162, 2310, [0, 54, 1613, 2464]],
    back: [161, 2295, [0, 68, 1590, 2448]],
    side: [164, 2343, [0, 0, 1658, 2500]],
  },
  "peak-design-travel-backpack-20l": {
    front: [186, 2410, [0, 0, 1823, 2500]],
    back: [192, 2417, [0, 0, 1839, 2500]],
    side: [174, 2394, [0, 0, 1500, 2500]],
  },
  "peak-design-travel-backpack-30l": {
    front: [138, 2362, [0, 0, 1637, 2500]],
    back: [138, 2362, [0, 0, 1678, 2500]],
    side: [135, 2365, [0, 0, 1769, 2500]],
  },
  "peak-design-travel-backpack-45l": {
    front: [131, 2357, [0, 0, 1621, 2500]],
    back: [156, 2384, [0, 0, 1647, 2500]],
    side: [159, 2381, [0, 0, 1233, 2500]],
  },
  "peak-design-travel-duffel-35l": {
    front: [728, 2351, [0, 0, 3670, 2500]],
    back: [461, 2089, [0, 0, 3340, 2500]],
    side: [512, 2130, [0, 0, 2277, 2500]],
  },
  "peak-design-travel-duffel-50l": {
    front: [911, 2397, [-162, 0, 3594, 2500]],
    side: [864, 2353, [0, 0, 1831, 2500]],
  },
  "peak-design-travel-duffel-65l": {
    front: [781, 2367, [0, 0, 3482, 2500]],
    back: [495, 2089, [0, 0, 3291, 2500]],
    side: [471, 2068, [0, 0, 1996, 2500]],
  },
  "peak-design-travel-duffel-80l": {
    front: [875, 2395, [0, 0, 3324, 2500]],
    side: [872, 2385, [0, 0, 1756, 2500]],
  },
  "bellroy-venture-sling-10l": {
    front: [35, 2408, [0, 0, 6596, 2445]],
    back: [36, 2562, [0, 0, 5746, 2599]],
  },
  "bellroy-venture-sling-9l": {
    front: [34, 2558, [0, 0, 6239, 2593]],
    back: [36, 2564, [0, 0, 5946, 2600]],
  },
  "bellroy-venture-sling-6l": {
    front: [35, 2558, [0, 0, 6339, 2594]],
    back: [37, 2566, [0, 0, 5379, 2604]],
  },
  "bellroy-venture-hip-pack-1-5l": {
    front: [35, 2542, [0, 0, 6596, 2577]],
    back: [35, 2540, [0, 0, 5653, 2596]],
  },
  "bellroy-venture-ready-sling-4l": {
    front: [166, 2224, [0, -131, 6596, 2242]],
    side: [166, 2220, [0, 0, 1650, 2238]],
  },
  "bellroy-venture-ready-sling-2-5l": {
    front: [35, 2066, [0, 0, 6596, 2101]],
    back: [126, 2564, [0, 0, 4933, 2600]],
  },
  "bellroy-venture-travel-crossbody-3l": {
    front: [260, 1920, [0, 0, 3371, 2576]],
    // Blank below, as deep as the strap that hangs under the front, so the back's straps stay clear of the front's label.
    back: [501, 2546, [0, 0, 3382, 3354]],
  },
  "bellroy-venture-messenger-16l": {
    front: [968, 2542, [0, 0, 2776, 2571]],
    back: [1005, 2540, [0, 0, 2658, 2570]],
  },
  "bellroy-venture-messenger-22l": {
    front: [954, 2542, [0, 0, 2797, 2571]],
    back: [918, 2541, [0, 0, 2815, 2571]],
  },
  "peak-design-travel-duffelpack-65l": {
    front: [179, 2368, [0, 0, 1600, 2500]],
    back: [175, 2311, [0, -33, 2079, 2439]],
    side: [182.1, 2410.6, [0, -44, 1158, 2545]],
  },
  "peak-design-travel-weekender-25l": {
    front: [604, 2355, [0, 0, 2822, 2500]],
    back: [624, 2393, [0, -35, 2851, 2536]],
    side: [615, 2359, [0, 0, 2171, 2500]],
  },
  "troubadour-apex-backpack-4-0-22l": {
    front: [175, 2317, [0, 51, 1678, 2445]],
    back: [174, 2302, [0, 22, 1988, 2429]],
    side: [179, 2369, [0, 0, 1681, 2500]],
  },
  "troubadour-apex-slim-backpack-16l": {
    front: [225, 2363, [0, 0, 1593, 2500]],
    back: [189, 2348, [0, 0, 2299, 2500]],
    side: [216, 2365, [0, 0, 1198, 2500]],
  },
  "troubadour-apex-travel-backpack-33l": {
    front: [210, 2322, [0, 44, 1745, 2452]],
    back: [218, 2394, [0, -26, 1674, 2527]],
    side: [215, 2368, [0, 0, 1647, 2500]],
  },
  "bellroy-venture-ready-duffel-40l": {
    front: [1385, 2527.5, [0, 0, 2127, 2565]],
    back: [1416, 2534, [0, 0, 2140, 2565]],
  },
  "bellroy-venture-ready-duffel-55l": {
    front: [1389.5, 2529, [0, 0, 2138, 2565]],
    back: [1375, 2528.5, [0, 0, 2365, 2567]],
  },
  "bellroy-venture-grab-pack-27l": {
    front: [270.5, 2535.5, [0, 0, 1560, 2573]],
    side: [270.5, 2535.5, [0, 0, 1759, 2573]],
    back: [280, 2536.5, [0, 0, 1565, 2573]],
  },
  "bellroy-venture-hauler-pack-57l": {
    front: [108.5, 2533.5, [0, 0, 1406, 2575]],
    side: [101, 2537.5, [0, 0, 1140, 2575]],
    back: [116, 2537.5, [0, 0, 1491, 2575]],
  },
  "bellroy-venture-travel-pack-26l": {
    front: [174.5, 2534.5, [0, 0, 1544, 2573]],
    side: [39, 2534.5, [0, 0, 1319, 2573]],
    back: [195.5, 2534.5, [0, 0, 1598, 2573]],
  },
  "bellroy-lite-travel-pack-30l": {
    front: [272.5, 2532, [0, 0, 1763, 2573]],
    back: [182.5, 2534, [0, 0, 1771, 2573]],
  },
  "bellroy-lite-travel-pack-38l": {
    front: [230.5, 2535.5, [0, 0, 1789, 2573]],
    side: [50, 2536.5, [0, 0, 1353, 2573]],
    back: [141.5, 2534.5, [0, 0, 1896, 2573]],
  },
  "bellroy-venture-ready-pack-26l": {
    front: [179, 2535.5, [0, 0, 1505, 2573]],
    back: [174.5, 2539, [0, 0, 1570, 2573]],
  },
  "daily-tote-16l": {
    front: [1102, 2372, [0, 0, 1940, 2500]],
    back: [1102, 2372, [0, 0, 2102, 2500]],
  },
  "daily-tote-21l": {
    front: [1049, 2372, [0, 0, 2121, 2500]],
  },
  "thule-aion-sling-2l": {
    front: [711, 2366, [0, 0, 4013, 2500]],
    back: [665, 2226, [0, 0, 4094, 2500]],
  },
  "thule-aion-duffel-35l": {
    front: [840, 2214, [0, 0, 2935, 2500]],
    back: [862, 2368, [0, 0, 3162, 2500]],
  },
  "thule-aion-travel-backpack-28l": {
    front: [328, 2367, [0, 0, 1661, 2500]],
    back: [334, 2362, [0, 0, 1652, 2500]],
  },
  "thule-aion-travel-backpack-40l": {
    front: [275, 2367, [0, 0, 1632, 2500]],
    back: [323, 2351, [0, 0, 1579, 2500]],
  },
  "tortuga-travel-backpack-34l": {
    front: [280, 2372, [0, 0, 1656, 2500]],
    side: [232, 2372, [0, 0, 1706, 2500]],
    back: [264, 2372, [0, 0, 1705, 2500]],
  },
  "tortuga-travel-backpack-40l": {
    front: [259, 2372, [0, 0, 1586, 2500]],
    side: [259, 2372, [0, 0, 2374, 2500]],
    back: [242, 2372, [0, 0, 1621, 2500]],
  },
  "aer-slim-pouch-2": {
    front: [307.9, 2528.2, [0, 0, 4350, 2576]],
    side: [281.5, 2515.1, [0, 0, 1192, 2576]],
    back: [267.1, 2533.3, [0, 0, 4401, 2576]],
  },
  "aer-travel-kit-3": {
    front: [37.8, 2532.3, [0, 0, 4143, 2577]],
    side: [27.8, 2538.6, [0, 0, 1666, 2577]],
    back: [41.2, 2488.5, [0, 0, 3913, 2576]],
  },
  "aer-travel-kit-3-small": {
    front: [38.8, 2531.4, [0, 0, 4759, 2578]],
    side: [31, 2533.6, [0, 0, 1887, 2576]],
    back: [38.7, 2501.3, [0, 0, 4760, 2578]],
  },
  "alpaka-elements-tech-case-max": {
    front: [208.7, 2536, [0, 0, 3820, 2577]],
    back: [40.7, 2493.8, [0, 0, 4086, 2578]],
  },
  "alpaka-elements-tech-case-mini": {
    front: [38.2, 2513.9, [0, 0, 4430, 2577]],
    back: [38.4, 2513.7, [0, 0, 4509, 2577]],
  },
  "pioneer-carry-panda-pack-xl": {
    front: [174.3, 2456.4, [0, 0, 1927, 2500]],
    side: [184.9, 2438.4, [0, 0, 1644, 2500]],
    back: [169.3, 2456.8, [0, 0, 2092, 2500]],
  },
  "pioneer-carry-threshold-pack": {
    front: [154.9, 2453.2, [0, 0, 1747, 2500]],
    side: [125, 2391.9, [0, 0, 1439, 2500]],
    back: [163.1, 2397.2, [0, 0, 1833, 2500]],
  },
  "pioneer-carry-duration-pack": {
    front: [189.1, 2450.7, [0, 0, 1772, 2500]],
    side: [128.6, 2448.5, [0, 0, 2088, 2500]],
    back: [139.1, 2447.8, [0, 0, 2178, 2500]],
  },
  "pioneer-carry-savant-pack": {
    front: [176.3, 2453, [0, 0, 1728, 2500]],
    side: [133.9, 2452.8, [0, 0, 1469, 2500]],
    back: [141.3, 2447, [0, 0, 2005, 2500]],
  },
  "peak-design-everyday-backpack-20l": {
    front: [165, 2456, [0, 0, 1950, 2500]],
    side: [223, 2398, [0, 0, 1255, 2500]],
    back: [167, 2422, [0, 0, 1966, 2500]],
  },
  "peak-design-everyday-backpack-30l": {
    front: [120, 2440, [0, 0, 2040, 2500]],
    side: [156, 2418, [0, 0, 1356, 2500]],
    back: [193, 2432, [0, 0, 1872, 2500]],
  },
  "peak-design-everyday-backpack-zip-15l": {
    front: [155, 2456, [0, 0, 1616, 2500]],
    side: [125, 2383, [0, 0, 1240, 2500]],
    back: [141, 2370, [0, 0, 1887, 2500]],
  },
  "peak-design-everyday-backpack-zip-20l": {
    front: [190, 2456, [0, 0, 1562, 2500]],
    side: [145, 2441, [0, 0, 1306, 2500]],
    back: [141, 2354, [0, 0, 1921, 2500]],
  },
  "peak-design-everyday-messenger-13l": {
    front: [185, 2455, [0, 0, 3374, 2500]],
    side: [78, 2453, [0, 0, 2348, 2500]],
    back: [156, 2381, [0, 0, 3539, 2500]],
  },
  "peak-design-everyday-sling-3l": {
    front: [120, 2453, [0, 0, 3958, 2500]],
    side: [70, 2449, [0, 0, 2249, 2500]],
    back: [57, 1874, [0, 0, 4115, 2500]],
  },
  "peak-design-everyday-sling-6l": {
    front: [135, 2453, [0, 0, 3622, 2500]],
    side: [137, 2449, [0, 0, 1830, 2500]],
    back: [94, 2010, [0, 0, 3488, 2500]],
  },
  "peak-design-everyday-sling-10l": {
    front: [47, 2447, [0, 0, 3933, 2500]],
    side: [129, 2449, [0, 0, 2033, 2500]],
    back: [57, 2018, [0, 0, 3829, 2500]],
  },
  "peak-design-everyday-tote-15l": {
    front: [1170, 2456, [0, 0, 1855, 2500]],
    side: [137, 2449, [0, 0, 1581, 2500]],
  },
  "peak-design-everyday-totepack-20l": {
    front: [266, 2456, [0, 0, 1687, 2500]],
    side: [90, 2436, [0, 0, 1403, 2500]],
    back: [120, 2437, [0, 0, 1875, 2500]],
  },
  "peak-design-city-sling-2l": {
    front: [131, 2358, [0, 0, 4691, 2500]],
    back: [131, 2358, [0, 0, 4843, 2500]],
  },
  "able-carry-max-backpack-30l": {
    front: [240, 2368, [0, 0, 1548, 2500]],
    side: [221, 2368, [0, 0, 1475, 2500]],
    back: [286, 2368, [0, 0, 2227, 2500]],
  },
  "able-carry-max-backpack-32l": {
    front: [250, 2368, [0, 0, 1553, 2500]],
    side: [221, 2220, [0, 0, 1529, 2500]],
    back: [256, 2368, [0, 0, 2368, 2500]],
  },
  "bellroy-tech-kit": {
    front: [40.6, 2477.3, [0, 0, 4986, 2577]],
  },
  "bellroy-tech-kit-compact": {
    front: [39.3, 2480.5, [0, 0, 4101, 2577]],
  },
  "bellroy-lite-tech-kit": {
    front: [40.5, 2512.4, [0, 0, 3578, 2577]],
  },
  "alpaka-traverse-backpack-30l": {
    front: [125, 2372, [0, 0, 1707, 2500]],
    side: [154, 2354, [0, 0, 2327, 2500]],
    back: [125, 2372, [0, 0, 1876, 2500]],
  },
  "alpaka-traverse-backpack-38l": {
    front: [125, 2372, [0, 0, 1829, 2500]],
  },
  "bellroy-classic-messenger-13l": {
    front: [1049.1, 2532.6, [0, 0, 2506, 2569]],
    side: [223.4, 2533.8, [0, 0, 2383, 2573]],
    back: [1016.8, 2533.7, [0, 0, 2533, 2569]],
  },
  "bellroy-classic-messenger-6l": {
    front: [1109.8, 2499.2, [0, 0, 2249, 2566]],
    side: [37.6, 2299.2, [0, 0, 1972, 2573]],
    back: [1116.4, 2531.7, [0, 0, 2223, 2566]],
  },
  "bellroy-classic-messenger-gaming-edition-8l": {
    front: [1177.7, 2534.2, [0, 0, 2561, 2569]],
    side: [38, 2536.8, [0, 0, 2291, 2573]],
    back: [1177, 2532.4, [0, 0, 2613, 2569]],
  },
  "bellroy-transit-sling-5l": {
    front: [222, 2540.7, [0, 0, 4200, 2577]],
    back: [905.7, 2542.9, [0, 0, 4491, 2579]],
  },
  "bellroy-transit-travel-pack-pro": {
    front: [175.3, 2535.2, [0, 0, 1669, 2573]],
    side: [39.5, 2446.7, [0, 0, 1605, 2573]],
    back: [210.5, 2535.8, [0, 0, 1650, 2573]],
  },
  "bellroy-transit-workpack-20l": {
    front: [169.2, 2535.5, [0, 0, 1582, 2573]],
    side: [36.2, 2367.2, [0, 0, 1437, 2573]],
    back: [146.9, 2537.8, [0, 0, 1661, 2573]],
  },
  "bellroy-transit-workpack-26l": {
    front: [131.5, 2533.7, [0, 0, 1607, 2573]],
    back: [190, 2533.6, [0, 0, 1560, 2573]],
  },
  "bellroy-transit-workpack-pro-22l": {
    front: [217.4, 2536.6, [0, 0, 1556, 2573]],
    back: [225.9, 2535.9, [0, 0, 1589, 2573]],
  },
  "bellroy-transit-workpack-pro-28l": {
    front: [218.5, 2534.6, [0, 0, 1555, 2573]],
    back: [125.6, 2533.5, [0, 0, 1646, 2573]],
  },
  "thule-subterra-2-backpack-21l": {
    front: [233, 2368, [0, 0, 1591, 2500]],
    back: [241, 2362, [0, 0, 1592, 2500]],
  },
  "thule-subterra-2-backpack-27l": {
    front: [280, 2368, [0, 0, 1684, 2500]],
    back: [287, 2298, [0, 0, 1617, 2500]],
  },
  "thule-subterra-2-convertible-carry-on-40l": {
    front: [176, 2366, [0, 0, 1726, 2500]],
    back: [149, 2367, [0, 0, 1770, 2500]],
  },
  "thule-subterra-2-travel-backpack-26l": {
    front: [234, 2367, [0, 0, 1755, 2500]],
    back: [294, 2289, [0, 0, 1634, 2500]],
  },
  "minaal-crossbody-2-0": {
    front: [127.9, 2456.6, [0, 0, 5866, 2500]],
    back: [221, 2283, [0, 0, 4321, 2500]],
  },
  "tomtoc-aviator-t33-1-5l": {
    front: [30.4, 1801.2, [0, 0, 4893, 2240]],
    back: [42, 1770.8, [0, 0, 6190, 2500]],
  },
  "tomtoc-aviator-t33-2-5l": {
    front: [43.4, 1519.7, [0, 0, 4055, 1610]],
    back: [43.4, 1519.7, [0, 0, 4646, 2500]],
  },
  "tomtoc-aviator-t33-3-5l": {
    front: [40.1, 2409.2, [0, 0, 6500, 2443]],
  },
  "tomtoc-aviator-t35-1-5l": {
    front: [773.1, 2456.6, [0, 0, 4739, 2500]],
    back: [772.8, 2403.6, [0, 0, 3963, 2500]],
  },
  "tomtoc-aviator-t35-2-5l": {
    front: [651.4, 2456.6, [0, 0, 5356, 2500]],
    back: [660.3, 2386.5, [0, 0, 4339, 2500]],
  },
  "tomtoc-aviator-t35-3-5l": {
    front: [609.1, 2456.6, [0, 0, 5216, 2500]],
    back: [622.2, 2352.3, [0, 0, 4218, 2500]],
  },
  "tomtoc-aviator-t37-1-3l": {
    front: [215.9, 2430.6, [0, 0, 2185, 2500]],
    side: [215.9, 2430.6, [0, 0, 1553, 2500]],
    back: [215.9, 2430.6, [0, 0, 2474, 2500]],
  },
  "tomtoc-urbanex-t77-22l": {
    front: [202, 2314.6, [0, 0, 1634, 2500]],
    back: [202, 2314.6, [0, 0, 2360, 2500]],
  },
  "tomtoc-urbanex-t77-26l": {
    front: [139.1, 2312.4, [0, 0, 1546, 2500]],
    back: [138.7, 2312, [0, 0, 2315, 2500]],
  },
  "patagonia-black-hole-duffel-100l": {
    front: [187, 1300, [0, 0, 2500, 1376]],
    back: [124, 1202, [0, 0, 2500, 1254]],
  },
  "patagonia-black-hole-duffel-40l": {
    front: [234, 1431, [0, 0, 2500, 1486]],
    side: [849, 2421, [0, 0, 2230, 2500]],
    back: [211, 1350, [0, 0, 2500, 1405]],
  },
  "patagonia-black-hole-duffel-55l": {
    front: [222, 1331, [0, 0, 2500, 1383]],
    back: [237, 1292, [0, 0, 2500, 1346]],
  },
  "patagonia-black-hole-duffel-70l": {
    front: [107, 1246, [0, 0, 2500, 1301]],
    back: [140, 1281, [0, 0, 2500, 1336]],
  },
  "patagonia-black-hole-micro-mlc-22l": {
    front: [95, 2423, [0, 0, 1687, 2500]],
    side: [155, 2419, [0, 0, 1398, 2500]],
    back: [265, 2419, [0, 0, 1854, 2500]],
  },
  "patagonia-black-hole-mini-mlc-30l": {
    front: [191, 2407, [0, 0, 1721, 2500]],
    side: [142, 2342, [0, 0, 1710, 2500]],
    back: [168, 2168, [0, 0, 1873, 2500]],
  },
  "patagonia-black-hole-mlc-45l": {
    front: [157, 2375, [0, 0, 1821, 2500]],
    side: [160, 2262, [0, 0, 1483, 2500]],
    back: [125, 2340, [0, 0, 2200, 2500]],
  },
  "patagonia-black-hole-pack-25l": {
    front: [77, 2419, [0, 0, 1688, 2500]],
    side: [77, 2419, [0, 0, 1503, 2500]],
    back: [110, 2358, [0, 0, 1802, 2500]],
  },
  "patagonia-black-hole-pack-32l": {
    front: [90, 2419, [0, 0, 1801, 2500]],
    side: [77, 2346, [0, 0, 1750, 2500]],
    back: [77, 2340, [0, 0, 1755, 2500]],
  },
  "codeofbell-annex-liner-ii": {
    front: [255, 2190, [0, 0, 3262, 2500]],
    back: [562, 2326, [0, 0, 3167, 2500]],
  },
  "cotopaxi-allpa-50l-adventure-travel-pack": {
    front: [125, 2325, [0, 0, 1446, 2500]],
    side: [125, 2365, [0, 0, 1514, 2500]],
    back: [125, 2320, [0, 0, 1589, 2500]],
  },
  "db-weigh-lighter-helmet-bag-32l": {
    front: [165, 1038, [145, 86, 909, 1052]],
    back: [181, 1040, [134, 1224, 928, 1054]],
  },
  "matador-30l-packable-duffel": {
    front: [72, 429, [11, 43, 741, 443]],
    back: [40, 611, [24, 0, 1172, 655]],
  },
  "matador-freefly-packable-duffle": {
    front: [322, 843, [45, 106, 1111, 930]],
    side: [320, 843, [1535, 1138, 523, 858]],
    back: [325, 843, [43, 1137, 1112, 874]],
  },
  "matador-x-carryology-edx-ultra-messenger": {
    front: [15, 709, [41, 128, 1147, 722]],
    side: [15, 707, [1565, 1001, 389, 721]],
    back: [18, 709, [40, 999, 1149, 724]],
  },
  "piorama-delta": {
    front: [92, 1141, [142, 109, 929, 1157]],
    side: [50, 1102, [1469, 1398, 774, 1116]],
    back: [285, 2367, [0, 0, 1852, 2500]],
  },
  "piorama-delta-expanded": {
    front: [13, 1098, [249, 150, 701, 1112]],
    side: [15, 1097, [1380, 1400, 820, 1109]],
    back: [133, 2316, [0, 0, 1481, 2500]],
  },
  "osprey-daylite-13l": {
    front: [365.2, 2534.4, [0, 0, 1383, 2573]],
    back: [298.5, 2354.1, [0, 0, 1678, 2573]],
  },
  "osprey-daylite-carry-on-travel-pack-35l": {
    front: [125.8, 2537.8, [0, 0, 1864, 2573]],
    side: [178.6, 2512.9, [0, 0, 2063, 2573]],
    back: [122, 2532, [0, 0, 1785, 2573]],
  },
  "osprey-daylite-carry-on-travel-pack-44l": {
    front: [112.1, 2539.4, [0, 0, 1862, 2573]],
    side: [112, 2478.3, [0, 0, 2061, 2573]],
  },
  "osprey-daylite-duffel-30l": {
    front: [907.6, 2537.4, [0, 0, 3343, 2577]],
    back: [856.6, 2537.6, [0, 0, 3303, 2576]],
  },
  "osprey-daylite-duffel-45l": {
    front: [854.6, 2538, [0, 0, 3513, 2579]],
    back: [882.7, 2538.6, [0, 0, 3344, 2577]],
  },
  "osprey-daylite-duffel-60l": {
    front: [843.1, 2535.6, [0, 0, 3438, 2578]],
    back: [809, 2537.2, [0, 0, 3421, 2578]],
  },
  "osprey-daylite-expandable-travel-pack-26-6": {
    front: [318, 2517.4, [0, 0, 1799, 2573]],
    back: [222, 2530.7, [0, 0, 1905, 2573]],
  },
  "osprey-daylite-plus-20l": {
    front: [228, 2522.6, [0, 0, 1490, 2573]],
    back: [271, 2312.3, [0, 0, 1447, 2573]],
  },
  "osprey-daylite-sling": {
    front: [848, 2529.5, [0, 0, 1183, 2573]],
    back: [905.4, 2528.3, [0, 0, 1461, 2573]],
  },
  "osprey-fairview-40": {
    front: [180, 2367, [0, 0, 1734, 2500]],
  },
  "osprey-fairview-70": {
    front: [180, 2368, [0, 0, 1591, 2500]],
  },
  "osprey-farpoint-40": {
    front: [198, 2368, [0, 0, 1737, 2500]],
  },
  "osprey-farpoint-55": {
    front: [139, 2366, [0, 0, 1740, 2500]],
  },
  "osprey-farpoint-70": {
    front: [183, 2367, [0, 0, 1586, 2500]],
  },
  "osprey-sojourn-porter-30l": {
    front: [178, 2370, [0, 0, 1765, 2500]],
  },
  "osprey-sojourn-porter-46l": {
    front: [177, 2374, [0, 0, 1724, 2500]],
  },
  "osprey-sojourn-porter-65l": {
    front: [152, 2373, [0, 0, 1615, 2500]],
  },
  "osprey-transporter-expandable-travel-pack-26-6": {
    front: [435, 2371, [0, 0, 1668, 2500]],
    side: [178, 2186, [0, 0, 1761, 2500]],
    back: [155, 2368, [0, 0, 2207, 2500]],
  },
  "osprey-transporter-travel-pack-36": {
    front: [330, 2370, [0, 0, 1888, 2500]],
  },
  "osprey-transporter-travel-pack-44": {
    front: [262, 2370, [0, 0, 1759, 2500]],
  },
  "piorama-adjustable-bag-a10": {
    front: [53, 386, [0, 0, 650, 447]],
  },
  "piorama-adjustable-bag-a10-backpack": {
    front: [32, 940, [-32, -32, 582, 972]],
    side: [32, 932, [-32, -32, 777, 964]],
    back: [31, 926, [-31, -31, 607, 1044]],
  },
  "aer-day-pack-3": {
    front: [75.5, 909, [0, 0, 694, 938]],
    side: [79.5, 922.3, [0, 0, 710, 952]],
    back: [73.9, 905.3, [0, 0, 710, 934]],
  },
  "aer-duffel-pack-3": {
    front: [57, 512, [0, 0, 338, 528]],
    side: [56.5, 512.5, [0, 0, 385, 531]],
    back: [62, 516, [0, 0, 345, 533]],
  },
  "aer-fit-pack-3": {
    front: [98.8, 949, [0, 0, 688, 982]],
    side: [110, 959, [0, 0, 862, 992]],
    back: [93.7, 939.1, [0, 0, 704, 969]],
  },
  "aer-flight-pack-3": {
    front: [105.2, 960.5, [0, 0, 832, 991]],
    side: [93.8, 946.2, [0, 0, 757, 976]],
    back: [106, 958, [0, 0, 836, 989]],
  },
  "aer-go-duffel-2": {
    front: [259.5, 527.5, [0, 0, 477, 547]],
    side: [249, 529, [0, 0, 285, 547]],
    back: [268.5, 533.5, [0, 0, 484, 552]],
  },
  "aer-go-tote-2": {
    front: [467.3, 1063.8, [0, 0, 559, 1098]],
    side: [467.6, 1066.2, [0, 0, 390, 1100]],
    back: [472.2, 1064.4, [0, 0, 565, 1098]],
  },
  "aer-pro-pack-24l": {
    front: [67.6, 910.6, [0, 0, 673, 940]],
    side: [69, 918.5, [0, 0, 747, 949]],
    back: [66.9, 910.2, [0, 0, 702, 939]],
  },
  "aer-slim-pack-2": {
    front: [85.9, 861.1, [0, 0, 669, 889]],
    side: [81, 858.4, [0, 0, 585, 886]],
    back: [84.8, 859.4, [0, 0, 658, 887]],
  },
  "aer-tech-pack-3": {
    front: [45.6, 887, [0, 0, 690, 916]],
    side: [50.3, 897, [0, 0, 737, 926]],
    back: [59.3, 897, [0, 0, 728, 926]],
  },
  "aer-travel-weekender": {
    front: [116, 379, [0, 0, 522, 395]],
    side: [113.5, 375.5, [0, 0, 312, 396]],
    back: [118.5, 383.5, [0, 0, 535, 410]],
  },
  "bellroy-classic-backpack-20l": {
    front: [151, 1583, [0, 0, 1038, 1613]],
    back: [235, 1599, [0, 0, 1064, 1630]],
  },
  "bellroy-classic-daypack-21l": {
    front: [121, 1593, [0, 0, 1127, 1623]],
    back: [186, 1594, [0, 0, 1113, 1626]],
  },
  "bellroy-classic-rolltop-26l": {
    front: [158, 1586, [0, 0, 1264, 1615]],
    back: [212, 1600, [0, 0, 1189, 1645]],
  },
  "bellroy-classic-sling-3l": {
    front: [29, 533, [169, 0, 1308, 561]],
  },
  "bellroy-classic-sling-5l": {
    front: [30, 542, [172, 0, 1312, 572]],
  },
  "bellroy-classic-sling-7l": {
    front: [28, 552, [129, 0, 1412, 580]],
  },
  "bellroy-classic-tote-16l": {
    front: [735, 1518, [0, 0, 1620, 1548]],
    back: [762, 1550, [0, 0, 1620, 1578]],
  },
  "bellroy-tokyo-side-bag-1l": {
    front: [1837.3, 2520.5, [0, 0, 1081, 2565]],
    back: [1830.7, 2532.2, [0, 0, 1079, 2565]],
  },
  "bellroy-tokyo-tote-15l": {
    front: [1174.7, 2531.2, [0, 0, 1923, 2566]],
    back: [1169.3, 2531, [0, 0, 1897, 2566]],
  },
  "bellroy-tokyo-totepack-20l": {
    front: [479.7, 2524.6, [0, 0, 1967, 2567]],
    back: [469.9, 2523.6, [0, 0, 1863, 2567]],
  },
  "bellroy-tokyo-totepack-compact-14l": {
    front: [486.3, 2522.1, [0, 0, 1905, 2568]],
    back: [446, 2528.4, [0, 0, 1876, 2568]],
  },
  "bellroy-tokyo-work-bag-20l": {
    front: [1338.6, 2522.7, [0, 0, 1701, 2566]],
    back: [1328.1, 2528.4, [0, 0, 1741, 2566]],
  },
  "able-carry-daily-backpack-20l": {
    front: [68, 891, [218, 228, 596, 909]],
    back: [245, 930, [186, 202, 589, 949]],
  },
  "black-ember-citadel-h2-25l": {
    front: [50, 748, [258, 138, 507, 763]],
    side: [78, 1099, [123, 41, 1011, 1126]],
    back: [47, 1060, [230, 56, 766, 1086]],
  },
  "black-ember-citadel-r3-20": {
    front: [64, 745, [51, 47, 510, 760]],
    side: [52, 732, [47, 46, 626, 760]],
    back: [56, 732, [52, 45, 544, 756]],
  },
  "black-ember-citadel-r3-25": {
    front: [49, 831, [92, 42, 553, 848]],
    side: [52, 982, [102, 50, 747, 1009]],
    back: [42, 886, [83, 52, 619, 919]],
  },
  "black-ember-forge-30": {
    front: [64, 1045, [230, 84, 863, 1066]],
    side: [60, 1021, [187, 113, 830, 1064]],
    back: [62, 1006, [113, 101, 882, 1037]],
  },
  "black-ember-forge-40": {
    front: [62, 960, [234, 103, 752, 980]],
    side: [58, 943, [255, 112, 810, 972]],
    back: [66, 929, [191, 133, 760, 950]],
  },
  "black-ember-forge-sb": {
    front: [124, 594, [38, 40, 739, 606]],
    side: [183, 813, [70, 58, 293, 830]],
    back: [172, 777, [55, 60, 948, 793]],
  },
  "black-ember-grip-sling-06": {
    front: [39, 380, [120, 523, 813, 388]],
    side: [66, 544, [125, 318, 1011, 604]],
    back: [39, 358, [94, 355, 806, 365]],
  },
  "black-ember-grip-sling-09": {
    front: [45, 490, [89, 423, 889, 500]],
    side: [66, 716, [59, 211, 1098, 731]],
  },
  "black-ember-grip-sling-12": {
    front: [63, 511, [36, 41, 767, 521]],
  },
  "boundary-supply-errant-mkii-x-pac-20l": {
    front: [101, 1524, [535, 218, 975, 1555]],
    side: [118, 1429, [583, 255, 881, 1458]],
    back: [162, 1586, [512, 154, 1023, 1618]],
  },
  "codeofbell-annex-case-ii": {
    front: [16, 775, [4, 9, 1385, 792]],
    side: [9, 402, [198, 108, 214, 410]],
    back: [6, 286, [49, 170, 501, 292]],
  },
  "codeofbell-x-pak-evo": {
    front: [33, 902, [260, 39, 525, 920]],
    side: [70, 912, [303, 44, 435, 931]],
    back: [82, 898, [220, 40, 572, 916]],
  },
  "codeofbell-x-pak-sport": {
    front: [120, 598, [0, 0, 395, 723]],
    side: [97, 558, [190, 26, 450, 666]],
    back: [80, 740, [0, 0, 432, 817]],
  },
  "codeofbell-x-pod-ii": {
    front: [26, 294, [17, 30, 910, 338]],
    side: [40, 577, [15, 29, 825, 595]],
    back: [153, 575, [-14, 24, 1020, 607]],
  },
  "dsptch-cinch-tote-25l": {
    front: [189, 1500, [157, 356, 1686, 1531]],
    side: [191, 1512, [544, 346, 1096, 1543]],
    back: [178, 1497, [195, 358, 1732, 1528]],
  },
  "dsptch-corpsware-market-tote-20l": {
    front: [42, 916, [4, 0, 1174, 935]],
    side: [498, 945, [257, -9, 449, 964]],
    back: [494, 946, [210, -5, 618, 965]],
  },
  "evergoods-civic-access-sling-2l": {
    front: [12, 528, [0, 15, 1429, 548]],
    back: [15, 677, [4, 121, 1975, 759]],
  },
  "evergoods-mountain-hip-pack-3-5l": {
    front: [12, 566, [50, 562, 1408, 578]],
    back: [11, 463, [56, 608, 1496, 565]],
  },
  "alpaka-bravo-backpack-23l": {
    front: [75, 892, [0, 0, 640, 920]],
    side: [72, 948, [0, 0, 790, 980]],
    back: [69, 935, [0, 0, 700, 966]],
  },
  "alpaka-bravo-brief-14": {
    front: [199, 690, [94, 215, 820, 713]],
    back: [194, 697, [97, 267, 838, 720]],
  },
  "alpaka-bravo-brief-16": {
    front: [161, 523, [237, 281, 574, 539]],
    back: [228, 703, [167, 265, 783, 727]],
  },
  "alpaka-bravo-sling-max-v2": {
    front: [16, 546, [0, 0, 796, 564]],
    side: [17, 546, [0, 0, 370, 566]],
    back: [27, 489, [0, 0, 742, 532]],
  },
  "alpaka-bravo-tote-v2-12l": {
    front: [460, 968, [150, 97, 768, 1002]],
    back: [446, 944, [171, 107, 730, 975]],
  },
  "alpaka-bravo-tote-v2-14l": {
    front: [423, 918, [171, 141, 720, 948]],
    back: [407, 905, [178, 144, 705, 934]],
  },
  "alpaka-bravo-totepack": {
    front: [216, 1318, [0, 0, 900, 1360]],
    side: [201, 1312, [0, 0, 560, 1350]],
    back: [193, 1291, [0, 0, 940, 1330]],
  },
  "alpaka-flow-satchel-10l": {
    front: [71, 895, [15, 30, 1210, 926]],
    side: [107, 1029, [45, 50, 730, 1062]],
    back: [70, 897, [21, 35, 1210, 926]],
  },
  "alpaka-flow-satchel-2l": {
    front: [392, 660, [0, 10, 460, 680]],
    back: [175.6, 660.3, [0, 10, 780, 720]],
  },
  "alpaka-flow-satchel-4l": {
    front: [8, 253, [317, 283, 548, 262]],
    back: [169.2, 596.9, [104, 282, 798, 638]],
  },
  "alpaka-flow-totepack": {
    front: [68, 621, [283, 103, 642, 641]],
    back: [417, 1030, [184, 5, 680, 1141]],
  },
  "alpaka-metro-backpack-12l": {
    front: [58, 754, [0, 0, 518, 778]],
    side: [80, 963, [0, 0, 875, 992]],
    back: [52, 857, [0, 0, 666, 886]],
  },
  "alpaka-metro-backpack-pro-v2": {
    front: [20, 433, [0, 0, 318, 452]],
    side: [50, 985, [0, 0, 664, 1016]],
    back: [77, 965, [0, 0, 660, 996]],
  },
  "alpaka-metro-crossbody": {
    front: [29, 859, [257, 219, 484, 886]],
    back: [31, 889, [184, 159, 580, 988]],
  },
  "alpaka-metro-sling-max": {
    front: [91, 978, [151, 8, 722, 1008]],
    back: [69, 685, [228, 216, 550, 708]],
  },
  "alpaka-metro-sling-v2": {
    front: [66, 685, [253, 266, 531, 706]],
    back: [70, 658, [243, 271, 514, 679]],
  },
  "aer-cable-kit-3": {
    front: [10, 519, [17, 25, 932, 529]],
    side: [10, 523, [28, 25, 380, 532]],
    back: [10, 520, [16, 25, 948, 530]],
  },
  "aer-gym-tote-2": {
    front: [476, 984, [231, 98, 737, 1005]],
    side: [445, 970, [410, 111, 355, 990]],
    back: [468, 991, [226, 92, 746, 1015]],
  },
  "aer-pro-brief": {
    front: [139, 709, [18, 20, 865, 723]],
    side: [128, 719, [29, 21, 362, 741]],
    back: [142, 716, [18, 20, 873, 750]],
  },
  "aer-simple-pouch": {
    front: [26, 297, [21, 29, 433, 303]],
    side: [36, 315, [54, 46, 68, 321]],
    back: [23, 298, [9, 27, 429, 304]],
  },
  "aer-simple-tote": {
    front: [408, 960, [314, 99, 565, 980]],
    side: [391, 965, [447, 96, 265, 985]],
    back: [405, 960, [319, 99, 560, 980]],
  },
  "aer-tech-brief": {
    front: [220, 881, [114, 145, 967, 898]],
    side: [204, 872, [371, 159, 403, 889]],
    back: [212, 872, [140, 155, 949, 889]],
  },
  "aer-tech-sling-3": {
    front: [37, 568, [165, 329, 865, 579]],
    side: [15, 549, [419, 347, 369, 559]],
    back: [21, 554, [148, 344, 881, 593]],
  },
  "gossamer-gear-aero-jet": {
    front: [52, 1060, [131, 132, 811, 1083]],
    back: [68, 998, [45, 15, 964, 1018]],
  },
  "gossamer-gear-piku-sling": {
    front: [22, 245, [89, 52, 457, 250]],
    back: [72, 690, [30, 34, 1061, 776]],
  },
  "heimplanet-carry-essentials-commuter-pack-18l": {
    front: [75, 1271, [351, 74, 748, 1295]],
    side: [88, 1763, [453, 106, 1071, 1796]],
    back: [102, 1617, [465, 149, 1067, 1708]],
  },
  "heimplanet-transit-line-daypack-24l": {
    front: [81, 1752, [481, 106, 1126, 1786]],
    side: [110, 1846, [485, 34, 1323, 1961]],
    back: [96, 1769, [186, 79, 1539, 1839]],
  },
  "tomtoc-explorer-t21-10l": {
    front: [78, 768, [56, 387, 1508, 820]],
    back: [91, 562, [20, 274, 1042, 573]],
  },
  "tomtoc-navigator-t24-7l": {
    front: [110, 825, [257, 94, 502, 841]],
    back: [93, 759, [328, 110, 483, 773]],
  },
  "tomtoc-techpack-t73-x-pac-28l": {
    front: [38, 512, [9, -2, 394, 523]],
    side: [24, 505, [2, 1, 323, 515]],
    back: [41, 509, [1, 1, 485, 519]],
  },
  "tomtoc-urbanex-t30-10l": {
    front: [52, 723, [17, 3, 494, 737]],
    side: [64, 764, [9, -14, 439, 779]],
    back: [225, 832, [269, 62, 629, 909]],
  },
  "tomtoc-wander-t26-5-5l": {
    front: [185, 457, [230, 41, 596, 466]],
    back: [50, 599, [305, 623, 1156, 610]],
  },
  "waterfield-shinjuku-laptop-backpack": {
    front: [18, 773, [214, 73, 651, 788]],
    back: [90, 778, [246, 36, 664, 827]],
  },
  "waterfield-shinjuku-sling": {
    front: [30, 442, [161, 358, 872, 450]],
    back: [20, 665, [93, 53, 1391, 1070]],
  },
  "waterfield-tech-folio-backpack": {
    front: [80, 774, [129, 39, 773, 790]],
    side: [97, 782, [299, 31, 657, 814]],
    back: [105, 764, [189, 47, 690, 803]],
  },
  "waterfield-traverse-sling": {
    front: [8, 454, [38, 299, 996, 462]],
    back: [90, 553, [31, 198, 980, 602]],
  },
  "black-ember-kompak": {
    front: [116, 693, [201, 178, 562, 707]],
  },
  "black-ember-tkx": {
    front: [28, 523, [42, 41, 469, 541]],
  },
  "boundary-supply-arris-hauler-35l": {
    front: [39, 1971, [584, 187, 1227, 2011]],
    side: [34, 1712, [338, 153, 1251, 1746]],
    back: [85, 1588, [402, 138, 1242, 1859]],
  },
  "boundary-supply-rift-sling-4-5l": {
    front: [22, 609, [11, 19, 1040, 621]],
    back: [10, 536, [11, 19, 1004, 546]],
  },
  "fyro-citta-backpack-18l": {
    front: [10, 524, [421, 152, 391, 534]],
    side: [12, 557, [360, -822, 368, 568]],
    back: [49, 607, [369, 49, 488, 726]],
  },
  "moment-everything-backpack-17l": {
    front: [224, 3003, [625, 173, 2252, 3106]],
    side: [248, 3027, [632, 144, 2292, 3137]],
    back: [470, 2852, [707, 315, 2071, 2950]],
  },
  "moment-everything-travel-pack-28l": {
    front: [57, 804, [217, 62, 554, 820]],
    side: [14, 708, [4, 104, 407, 722]],
    back: [101, 815, [193, 44, 559, 836]],
  },
  "mystery-ranch-2-day-assault": {
    front: [52, 1606, [250, -34, 1101, 1637]],
    side: [55, 1617, [193, -33, 1266, 1663]],
    back: [51, 1628, [250, -34, 1100, 1667]],
  },
  "mystery-ranch-mission-rover-45": {
    front: [97, 1549, [273, -33, 1052, 1667]],
    side: [71, 1635, [202, -35, 1194, 1668]],
    back: [97, 1612, [246, -34, 1097, 1655]],
  },
  "mystery-ranch-rip-ruck-15": {
    front: [112, 1636, [311, -34, 977, 1667]],
    side: [140, 1590, [293, -33, 1012, 1621]],
    back: [105, 1489, [290, -32, 1019, 1525]],
  },
  "mystery-ranch-rip-ruck-32": {
    front: [41, 1635, [208, -34, 1184, 1667]],
    side: [75, 1601, [78, -34, 1337, 1632]],
    back: [65, 1498, [209, -31, 1078, 1535]],
  },
  "rework-outbound-travel-pack-30l": {
    front: [19, 961, [15, 19, 666, 980]],
    side: [42, 840, [18, 2, 648, 890]],
    back: [47, 964, [26, 16, 642, 983]],
  },
  "rework-toshi-sling-2-5l-v2": {
    front: [16, 751, [107, 105, 1323, 764]],
    back: [9, 495, [-1, 46, 917, 504]],
  },
  "rework-toshi-sling-5l-v2": {
    front: [17, 891, [83, 90, 1410, 908]],
    side: [85, 1263, [22, 41, 735, 1286]],
    back: [9, 446, [121, 73, 716, 454]],
  },
  "topo-designs-commuter-backpack-25l": {
    front: [171, 1533, [524, 186, 990, 1563]],
    back: [214, 1566, [464, 153, 1107, 1597]],
  },
  "topo-designs-daypack-classic-21-6l": {
    front: [154, 1648, [506, 86, 1036, 1680]],
    side: [145, 1635, [620, 114, 746, 1667]],
    back: [181, 1674, [513, 61, 1034, 1707]],
  },
  "topo-designs-global-pro-backpack-24l": {
    front: [40, 801, [244, 118, 544, 817]],
    side: [40, 850, [325, 55, 482, 898]],
    back: [37, 802, [241, 114, 538, 820]],
  },
  "topo-designs-klettersack-25l": {
    front: [205, 1682, [504, 161, 1037, 1733]],
    back: [163, 1644, [479, 193, 1069, 1679]],
  },
  "topo-designs-rover-pack-classic-20l": {
    front: [95, 1550, [512, 206, 1036, 1580]],
    back: [102, 1575, [493, 265, 1058, 1626]],
  },
  "topo-designs-rover-pack-mini-10l": {
    front: [194, 1431, [16, 26, 848, 1459]],
    side: [290, 2410, [21, -478, 1286, 2457]],
    back: [213, 1467, [14, 25, 867, 1496]],
  },
  "topo-designs-rover-pack-tech-24-3l": {
    front: [72, 1517, [511, 234, 1015, 1546]],
    back: [158, 1643, [385, 112, 1276, 1700]],
  },
  "able-carry-core-sling-mini": {
    front: [21, 546, [-6, 20, 960, 556]],
    side: [90, 1456, [563, 531, 875, 1481]],
    back: [18, 1020, [69, 849, 1782, 1038]],
  },
  "arcteryx-verro-20-backpack": {
    front: [62, 1263, [289, 337, 927, 1288]],
    side: [70, 1080, [507, 65, 485, 1216]],
    back: [123, 1066, [481, 62, 539, 1426]],
  },
  "bagsmart-blast-38l": {
    front: [148, 1073, [44, 34, 747, 1094]],
    back: [23, 629, [307, 70, 603, 667]],
  },
  "bagsmart-blast-pro-40l": {
    front: [192, 1105, [193, 290, 834, 1127]],
    side: [46, 605, [355, 85, 452, 620]],
    back: [40, 629, [360, 65, 496, 648]],
  },
  "ctactical-ct5-neo-sling": {
    front: [116, 755, [102, 387, 1296, 801]],
    side: [108, 762, [406, 358, 624, 825]],
    back: [122, 781, [151, 370, 1265, 820]],
  },
  "evergoods-civic-access-sling-1l": {
    front: [12, 484, [-28, 111, 1572, 513]],
    back: [10, 470, [-4, 104, 1427, 590]],
  },
  "evergoods-element-weathershed-22l": {
    front: [45, 1299, [209, 146, 1153, 1325]],
    side: [6, 314, [11, 8, 149, 320]],
    back: [55, 1292, [227, 74, 1077, 1429]],
  },
  "mission-workshop-rhake-ls": {
    front: [32, 1060, [205, 284, 764, 1094]],
    side: [33, 1053, [286, 263, 666, 1089]],
    back: [32, 1037, [152, 255, 866, 1107]],
  },
  "mission-workshop-spar-ultra-8l": {
    front: [20, 997, [39, 33, 686, 1017]],
    side: [136, 1456, [34, 24, 904, 1485]],
    back: [30, 1192, [35, 27, 900, 1305]],
  },
  "orbitkey-urban-sling-mini-2l": {
    front: [30, 501, [98, 147, 938, 510]],
    side: [23, 1277, [377, 342, 1246, 1300]],
    back: [22, 294, [165, 235, 716, 405]],
  },
  "osprey-transporter-roll-top-pack-30l": {
    front: [35, 912, [66, 60, 659, 930]],
    back: [33, 904, [63, 60, 775, 921]],
  },
  "patagonia-atom-sling-8l": {
    front: [437, 1613, [465, 130, 1028, 1645]],
    side: [222, 742, [187, 24, 427, 757]],
    back: [167, 720, [199, 12, 423, 790]],
  },
  "tortuga-expandable-backpack": {
    front: [34, 568, [11, 19, 455, 580]],
    side: [60, 1266, [24, 34, 953, 1291]],
    back: [83, 1740, [58, 18, 1247, 2023]],
  },
  "tortuga-travel-backpack-lite-40l": {
    front: [28, 728, [31, 30, 511, 743]],
    side: [66, 1821, [-123, 79, 1539, 1899]],
    back: [90, 1631, [185, 93, 1208, 1855]],
  },
  "dsptch-gym-work-pack-ballistic-nylon": {
    front: [46, 1649, [479, 219, 1100, 1681]],
    side: [200, 1766, [318, 90, 1557, 1800]],
    back: [100, 1682, [443, 196, 1156, 1715]],
  },
  "dsptch-mono-sling": {
    front: [95, 939, [-8, 3, 649, 958]],
    side: [124, 1477, [430, 373, 1248, 1505]],
    back: [149, 1502, [499, 313, 1283, 1650]],
  },
  "dsptch-rollpack-rnd-edition": {
    front: [33, 1697, [380, 200, 1342, 1730]],
    side: [33, 1689, [220, 207, 1451, 1722]],
    back: [33, 1701, [414, 198, 1387, 1734]],
  },
  "dsptch-ruckpack": {
    front: [55, 1718, [492, 183, 1096, 1751]],
    side: [49, 1707, [396, 175, 1259, 1740]],
    back: [56, 1714, [493, 181, 1087, 1747]],
  },
  "dsptch-slingpack-small": {
    front: [53, 465, [26, 27, 626, 494]],
    side: [102, 1041, [53, 41, 549, 1061]],
    back: [67, 483, [33, 24, 644, 628]],
  },
  "fjallraven-farden-carry-on-pack-42": {
    front: [96, 1522, [176, -31, 1149, 1552]],
    side: [20, 448, [250, 1, 251, 458]],
    back: [72, 1533, [168, -32, 1164, 1563]],
  },
  "fjallraven-raven-20": {
    front: [188, 1506, [319, -18, 863, 1535]],
    side: [41, 721, [245, -3, 415, 747]],
    back: [199, 1502, [319, -17, 861, 1534]],
  },
  "fjallraven-raven-28": {
    front: [190, 1518, [279, -28, 943, 1548]],
    side: [80, 768, [143, 3, 507, 801]],
    back: [180, 1505, [294, -17, 912, 1535]],
  },
  "fjallraven-skule-28": {
    front: [164, 1532, [288, -31, 922, 1562]],
    side: [147, 1452, [-23, -25, 1263, 1555]],
    back: [167, 1387, [334, -32, 814, 1563]],
  },
  "tom-bihn-aeronaut-30": {
    front: [225, 1252, [15, 13, 1843, 1275]],
    side: [70, 611, [1, 2, 371, 622]],
    back: [105, 862, [0, 0, 1224, 933]],
  },
  "tom-bihn-pilot": {
    front: [178, 1109, [389, 118, 1354, 1130]],
    back: [46, 560, [44, 37, 935, 572]],
  },
  "tom-bihn-side-effect": {
    front: [19, 1046, [52, 180, 2003, 1065]],
    back: [21, 498, [35, 66, 939, 507]],
  },
  "tom-bihn-side-hustle": {
    front: [17, 888, [12, 9, 1727, 905]],
    back: [58, 978, [11, 11, 1581, 996]],
  },
  "tom-bihn-smart-alec-2": {
    front: [34, 1229, [9, 13, 891, 1252]],
    back: [41, 1243, [9, 14, 899, 1317]],
  },
  "tom-bihn-synapse-25": {
    front: [66, 1296, [6, 10, 974, 1341]],
    side: [40, 1181, [9, 12, 849, 1214]],
    back: [126, 1502, [13, 14, 1252, 1532]],
  },
  "tom-bihn-synik-22": {
    front: [80, 1223, [10, 12, 887, 1247]],
    side: [41, 581, [7, 4, 405, 611]],
    back: [86, 1277, [123, 26, 1299, 1304]],
  },
  "tom-bihn-synik-26": {
    front: [48, 1293, [10, 12, 1016, 1318]],
    back: [37, 688, [25, 22, 553, 702]],
  },
  "tom-bihn-techonaut-45": {
    front: [23, 413, [27, 19, 310, 421]],
    side: [18, 420, [26, 32, 351, 448]],
    back: [24, 393, [20, 26, 363, 446]],
  },
  "pioneer-carry-safari-sling": {
    front: [38, 1180, [172, 796, 2296, 1228]],
    back: [950, 2272, [204, -40, 2296, 2320]],
  },
  "pioneer-carry-commuter-zip-wallet": {
    front: [163.5, 2721, [-3, 51, 4530, 2883]],
    back: [163.5, 2721, [-3, 51, 4530, 2883]],
  },
  "pioneer-carry-global-pouch": { front: [18, 2560, [0, 0, 3233, 2576]] },
  "pioneer-carry-global-pouch-raide": {
    front: [56.2, 2519.8, [0, 0, 3690, 2576]],
    side: [51.3, 2521.5, [0, 0, 1585, 2576]],
  },
  "heimplanet-transit-line-travel-pack-28l": {
    front: [233, 3097, [842, 422, 2244, 3218]],
    side: [273, 3309, [700, 86, 2504, 3438]],
    back: [264, 3315, [680, 82, 2746, 3446]],
  },
  "bellroy-lite-sling-7l": {
    front: [642, 2550, [315, 66, 5355, 2601]],
    side: [133, 5579, [1197, 1267, 3220, 5712]],
    back: [40, 2290, [290, 390, 5470, 2340]],
  },
  "bellroy-lite-sling-mini-4l": {
    front: [732, 2652, [282, 120, 5442, 2718]],
    side: [126, 5352, [1260, -1056, 4956, 5478]],
    back: [732, 3312, [300, 1752, 5856, 3390]],
  },
  "evergoods-transit-duffel-35l": {
    front: [543.3, 2526.5, [351, 1269, 3975, 2664]],
    side: [758.9, 4176.2, [1920, 2260, 3825, 4330]],
    back: [544.5, 2526.5, [246, 1269, 3975, 2664]],
  },
  "evergoods-transit-duffel-25l": {
    front: [606.4, 3048, [832, 1968, 4692, 3212]],
    side: [681.2, 3933, [2145, 2360, 3510, 4080]],
    back: [631.1, 3009.3, [144, 1305, 4362, 3162]],
  },
  "able-carry-core-sling": {
    front: [200.2, 2233.4, [126, 438, 4224, 2364]],
    side: [204, 3657.4, [9900, 5290, 2700, 3750]],
    back: [152.5, 2128.7, [102, 3246, 4206, 2238]],
  },
  "matador-45l-global-travel-pack": {
    front: [428, 3536, [0, 0, 2548, 3840]],
    back: [328, 4304, [0, 0, 3144, 4600]],
  },
  "tortuga-daypack-pro": {
    front: [475.5, 5149, [-27, 21, 3612, 5340]],
    side: [213.5, 4933.8, [72, 84, 3822, 5148]],
    back: [146.1, 3845.3, [150, 42, 3540, 4050]],
  },
  "tortuga-daily-carry-pro": {
    front: [130, 3477.4, [598, 310, 2856, 3608]],
    side: [192.7, 3519.4, [312, 398, 2954, 3672]],
    back: [457.7, 3751.2, [58, 54, 2908, 3892]],
  },
  "matador-35l-global-travel-pack": {
    front: [308, 3980, [0, 0, 2800, 4160]],
    side: [176.8, 4032.1, [0, 0, 2828, 4116]],
    back: [400, 3968, [0, 0, 3800, 4160]],
  },
  "peak-design-outdoor-backpack-18l": {
    front: [275, 4213, [759, 726, 2871, 4334]],
    back: [279, 3807, [657, 153, 3204, 4302]],
  },
  "peak-design-outdoor-backpack-25l": {
    front: [410, 4280, [1120, 220, 2800, 4400]],
    back: [333, 3843, [747, 189, 3096, 4131]],
  },
  "peak-design-outdoor-backpack-45l": {
    front: [252, 4005, [810, 144, 2916, 4122]],
    back: [306, 3915, [783, 99, 2988, 4293]],
  },
  "bellroy-lite-daypack-20l": {
    front: [600, 4110, [630, 380, 2570, 4230]],
    back: [620, 4130, [0, 350, 2990, 4250]],
  },
  "bellroy-lite-ready-pack-18l": {
    front: [380, 4110, [680, 430, 2490, 4240]],
    back: [290, 4060, [50, 480, 2880, 4180]],
  },
  "nomatic-system-travel-backpack-31l": {
    front: [408, 4148, [0, 0, 2800, 4224]],
    side: [327, 4641, [0, 0, 3900, 4860]],
    back: [270, 4539, [0, 0, 3900, 4710]],
  },
  "goruck-gr3-45l": {
    front: [176, 3860, [0, 0, 3200, 4000]],
    back: [232, 4336, [0, 0, 3400, 4600]],
  },
  "alpaka-elements-backpack-pro-24l": {
    front: [388, 4032, [0, 0, 3200, 4320]],
    side: [492, 3644, [0, 0, 2856, 3808]],
  },
  "evergoods-civic-daily-tote-24l": {
    front: [1380, 2804, [0, 0, 2280, 2904]],
    side: [1842, 3951, [0, 0, 1560, 4071]],
    back: [1998, 4170, [0, 0, 3636, 4320]],
  },
  "topo-designs-global-travel-bag-30l": {
    front: [234, 4494, [0, 0, 3390, 4626]],
    side: [120, 4035, [0, 0, 2070, 4280]],
    back: [205, 3755, [0, 0, 2795, 3950]],
  },
  "peak-design-outdoor-sling-7l": {
    front: [210, 2680, [0, 0, 4365, 2880]],
    back: [230, 2340, [0, 0, 4725, 2470]],
  },
  "peak-design-outdoor-sling-4l": {
    front: [285, 2485, [0, 0, 4380, 2605]],
    back: [264, 1748, [0, 0, 3860, 1856]],
  },
  "peak-design-outdoor-sling-2l": {
    front: [120, 2180, [0, 0, 4160, 2295]],
    back: [300, 1770, [0, 0, 4440, 1895]],
  },
  "alpaka-essential-backpack-16l": {
    front: [126, 4338, [0, 0, 3918, 4464]],
    back: [126, 4308, [0, 0, 3768, 4464]],
  },
  "alpaka-essential-backpack-pro-22l": {
    front: [330, 4302, [0, 0, 2940, 4428]],
    side: [315, 4215, [0, 0, 2515, 4405]],
    back: [294, 4266, [0, 0, 3864, 4392]],
  },
  "tom-bihn-bixi": {
    front: [252, 4361, [0, 0, 3451, 4487]],
    side: [147, 3699, [0, 0, 2409, 3807]],
    back: [198, 3678, [0, 0, 4104, 4122]],
  },
  "tom-bihn-luminary-15": {
    front: [126, 3810, [0, 0, 2610, 3918]],
    side: [204, 4224, [0, 0, 2250, 4344]],
    back: [135, 4488, [0, 0, 4077, 4884]],
  },
  "aer-travel-pack-4-remix": {
    front: [248, 3920, [0, 0, 3060, 4064]],
    side: [204, 3908, [0, 0, 3244, 4036]],
    back: [276, 3956, [0, 0, 3072, 4076]],
  },
  "six-moon-designs-all-day-carry-v2-35l": {
    front: [168, 4408, [0, 0, 3176, 4548]],
    side: [148, 3724, [0, 0, 3288, 3848]],
    back: [135, 4180, [0, 0, 2875, 4470]],
  },
  "six-moon-designs-all-day-carry-v2-45l": {
    front: [180, 4416, [0, 0, 3284, 4568]],
    side: [140, 4265, [0, 0, 3675, 4465]],
    back: [90, 4195, [0, 0, 2965, 4645]],
  },
  "tomtoc-light-t12-accessory-pouch-1l": {
    front: [78, 2004, [0, 0, 4344, 2556]],
    side: [546, 4062, [0, 0, 2106, 4614]],
  },
  "tomtoc-light-t12-accessory-pouch-1-8l": {
    front: [84, 2136, [0, 0, 4356, 2856]],
    side: [505, 3410, [0, 0, 2005, 3915]],
    back: [114, 2100, [0, 0, 4344, 2682]],
  },
  "tomtoc-terra-a27-portable-pouch": {
    front: [90, 2556, [0, 0, 4344, 2634]],
    side: [126, 4186, [0, 0, 2583, 4319]],
  },
  "tomtoc-navigator-t66-liteway-28l": {
    front: [405, 3895, [0, 0, 3190, 4040]],
    back: [345, 3925, [0, 0, 3045, 4240]],
  },
  "tomtoc-navigator-t66-liteway-40l": {
    front: [410, 4015, [0, 0, 2795, 4275]],
  },
  "tomtoc-navigator-t67-38l": {
    front: [390, 3855, [0, 0, 2995, 4005]],
    side: [210, 3700, [0, 0, 2835, 4035]],
    back: [410, 4165, [0, 0, 3060, 4345]],
  },
  "bagsmart-blast-4-5l-hanging-toiletry-bag": {
    front: [330, 2718, [0, 0, 4374, 2808]],
    back: [306, 2670, [0, 0, 4134, 2778]],
  },
  "bagsmart-faro-29l": {
    front: [550, 3910, [0, 0, 3000, 4240]],
    side: [528, 3828, [0, 0, 1749, 4158]],
    back: [495, 3870, [0, 0, 3150, 4255]],
  },
  "bagsmart-blast-28l": {
    front: [880, 3960, [0, 0, 2580, 4450]],
    side: [710, 3475, [0, 0, 1435, 3995]],
    back: [396, 3522, [0, 0, 3042, 4518]],
  },
  "bagsmart-faro-light-backpack-0-5": {
    front: [684, 4032, [0, 0, 2796, 4506]],
    back: [1008, 4326, [0, 0, 2664, 4464]],
  },
  "nomatic-system-travel-backpack-41l": {
    front: [390, 4380, [0, 0, 2680, 4750]],
    side: [370, 4200, [0, 0, 3220, 4555]],
    back: [430, 3970, [0, 0, 2720, 4210]],
  },
  "nomatic-system-hybrid-sling-3l": {
    front: [290, 3110, [0, 0, 4185, 3375]],
    back: [300, 3150, [0, 0, 4185, 3420]],
  },
  "nomatic-travel-duffel-bag-40l": {
    front: [365, 4365, [0, 0, 2910, 4630]],
    side: [320, 3970, [0, 0, 3030, 4220]],
    back: [410, 4025, [0, 0, 3240, 4180]],
  },
  "nomatic-travel-pouch-0-4l": {
    front: [264, 4302, [0, 0, 3360, 4560]],
    back: [120, 3684, [0, 0, 4302, 4014]],
  },
  "pioneer-carry-global-pouch-xl": {
    front: [93, 2886, [0, 0, 4698, 2976]],
    side: [138, 4326, [0, 0, 2664, 4458]],
    back: [100, 3050, [0, 0, 4695, 3140]],
  },
};

/** Where a view's width or depth line is centred: `[centre, width]`, the body's middle and the viewBox's width it was
 * measured on, in units from the viewBox's left edge. */
export type BodyCentre = readonly [centre: number, width: number];

/**
 * The middle of the bag's body in each front, side and back view, halfway between its left and right edges. The edges
 * are where the maker would measure the bag: under a messenger's flap, the body itself. Side pockets count. Flap
 * corners, wings, tabs, handles, straps, buckles, zip pulls, cords and hip belts do not, unless the maker counts them.
 * Where the published sizes disagree with the drawing or each other, the most trusted one is the reference.
 *
 * Set side to null only for a signed-off front, back and ¾ set, back to null as well only for a signed-off front and ¾
 * set, and iso (the ¾) to null as well only where the front alone is signed off. The front then anchors scale and
 * alignment. Set all but iso to null only for a state of a bag signed off as a ¾ alone.
 */
export const BODY_CENTRES: Readonly<
  Record<
    string,
    Readonly<
      | ({ front: BodyCentre } & (
          | { side: BodyCentre; back?: BodyCentre; iso?: never }
          | { side: null; back: BodyCentre | null; iso?: never }
          | { side: null; back: null; iso: null }
        ))
      | { front: null; side: null; back: null; iso?: never }
    >
  >
> = {
  "carryology-essentials-sling": { front: [800, 1552], side: [334.5, 864], back: [753, 1514] },
  "pioneer-carry-a4u-sling-2-0": { front: [518, 1042], side: [141, 244], back: [506, 983] },
  "aer-day-sling-4-max-ultra": { front: [456, 919], side: [189, 578], back: [555, 1122] },
  "able-carry-core-sling-plus": { front: [673, 1354], side: [228, 474], back: [698.5, 1364] },
  "rework-toshi-sling-6l-v2": { front: [653, 1306], side: [255.5, 512], back: [594, 1262] },
  "able-carry-daybreaker-2": { front: [299, 612], side: [214, 500], back: [417.5, 778] },
  "able-carry-max-edc": { front: [358, 716], side: [373, 668], back: [381.5, 876] },
  "able-carry-daily-plus-21l": { front: [815, 1628], side: [601, 1542], back: [891, 1839] },
  "able-carry-thirteen-daybag-13l": { front: [891, 1729], side: [572.5, 2002], back: [883.5, 1743] },
  "alpaka-momentum-duffel": { front: [408.8, 792], side: [208.2, 417], back: [405.5, 816] },
  "alpaka-momentum-sling": { front: [324.4, 638], side: [163.3, 303], back: [319.4, 660] },
  "alpaka-pivot-backpack-18l": { front: [357.5, 718], side: [262, 498], back: [354, 737] },
  "alpaka-pivot-duffel-28l": { front: [542, 1100], side: [251, 526], back: [571.5, 1134] },
  "alpaka-pivot-tote-28l": { front: [455.5, 892], side: [364.5, 718], back: [436, 897] },
  cicada: { front: [341, 722], side: [291.5, 782], back: [435.5, 850] },
  cp2: { front: [436, 840], side: [280.5, 819], back: [414.5, 854] },
  cpp2: { front: [313, 644], side: [267.5, 710], back: [383.5, 768] },
  "cpp2-20": { front: [333, 668], side: [233, 706], back: [343.5, 684] },
  ct15l: { front: [346, 693], side: [368.5, 593], back: [338, 675] },
  ct15p: { front: [345.5, 692], side: [376, 608], back: [338, 674] },
  ct21l: { front: [346, 693], side: [371.5, 599], back: [350.5, 698] },
  ct21p: { front: [370.5, 742], side: [394, 638], back: [378, 749] },
  ctb26: { front: [363, 697], side: [446.5, 681], back: [383, 772] },
  dfly: { front: [355.5, 690], side: [417.5, 691], back: [289.5, 600] },
  dfly36: { front: [544.5, 1086], side: [491, 995], back: [556, 1184] },
  dpx10: { front: [250, 487], side: [396, 605], back: [285, 539] },
  edx: { front: [455, 910], side: [539, 961], back: [453.5, 907] },
  "matador-18l-personal-item-travel-pack": { front: [390, 796], side: [311, 663], back: [427, 878] },
  "matador-x-pack-hacker-refraction-pro-packable-backpack": { front: [474, 994], side: [334, 747], back: [424, 822] },
  "mission-workshop-meridian-ls": { front: [395, 768], side: [412, 916], back: [415, 834] },
  mmtm: { front: [721.5, 1444], side: [517, 1254], back: [777.5, 1554] },
  "mokobara-briefcase": { front: [385, 772], side: [155.3, 311], back: [378.4, 759] },
  "tomtoc-explorer-t21-s": { front: [358.5, 674], side: [177.4, 597], back: [282, 655] },
  "scarters-terminal-backpack-t2": { front: [253.9, 510], side: [514.1, 864], back: [246.6, 516] },
  "scarters-terminal-backpack": { front: [401.75, 804], side: [407, 632], back: [437.5, 874] },
  slite: { front: [369, 782], side: [263.5, 717], back: [407.5, 764] },
  slited: { front: [387, 761], side: [632, 900], back: [388, 744] },
  toshi20: { front: [390, 774], side: [242, 837], back: [387.5, 771] },
  tp4: { front: [353, 706], side: [234.5, 739], back: [349, 719] },
  "tp4-35": { front: [434.5, 870], side: [285.5, 865], back: [438, 875] },
  wlh30: { front: [338.5, 677], side: [224.5, 730], back: [370, 749] },
  levo36: { front: [218.0, 455], side: [156.0, 420], back: [240.0, 470] },
  "pioneer-carry-panda-pack": { front: [406.5, 813], side: [375.0, 671], back: [436.0, 873] },
  "boundary-supply-errant-pro-x-pac-30l": { front: [363.0, 728], side: [247.0, 714], back: [351.0, 706] },
  ao25v2: { front: [321.0, 635], side: [255.0, 772], back: [291.5, 584] },
  "matador-24l-adventure-pack": { front: [357.0, 734], side: [222.0, 676], back: [333.0, 666] },
  toshi25: { front: [646.0, 1291], side: [445.0, 1255], back: [630.0, 1260] },
  "fyro-tenax-22l": { front: [357.0, 780], side: [465.0, 740], back: [398.0, 768] },
  ao25: { front: [280, 560], side: [210, 519], back: [280, 548] },
  "fyro-citta-sling-1l": { front: [581, 1107], side: [161.5, 378], back: [650.5, 1212] },
  "fyro-citta-sling-3l": { front: [535, 1091], side: [135.5, 334], back: [745, 1361] },
  "aer-sling-bag-3": { front: [202, 383], side: [144.5, 426], back: [197.5, 418] },
  "moment-everything-sling-4l": { front: [654, 1438], side: [203.5, 482], back: [565, 1152] },
  "evergoods-civic-access-pouch-0-5l": { front: [5132, 10129], side: null, back: [3979, 8624] },
  "evergoods-civic-access-pouch-1l": { front: [2263, 4528], side: null, back: [1803, 3604] },
  "evergoods-civic-access-pouch-2l": { front: [2137, 4276], side: null, back: [2157, 3896] },
  "alpaka-flight-pouch": { front: [3155, 5411], side: null, back: [2328, 5501] },
  "alpaka-flight-pouch-pro": { front: [2426, 4623], side: null, back: [2260, 4724] },
  chz22: { front: [743.5, 1551], side: [1164, 1844], back: [697, 1442] },
  chz26: { front: [770.5, 1563], side: [1369, 2009], back: [1199.5, 1942] },
  ctb20: { front: [844.5, 1690], side: [1310, 2104], back: [789, 1641] },
  ctb35: { front: [800.5, 1609], side: [1218, 1961], back: [1239, 2168] },
  cpl16: { front: [893, 1786], side: [1157, 1825], back: [888, 1803] },
  cpl24: { front: [900, 2013], side: [1162, 1858], back: [763, 1638] },
  mpl22: { front: [738, 1478], side: [1216, 1921], back: [698, 1396] },
  "alpaka-flight-sling-1l": { front: [1956.5, 3819], side: null, back: [1825, 3854] },
  "alpaka-flight-sling-2l": { front: [1929.5, 3827], side: null, back: [1860, 3926] },
  "alpaka-flight-tote-l": { front: [879, 1758], side: null, back: [888, 1777] },
  "alpaka-flight-tote-m": { front: [878, 1755], side: null, back: [852.5, 1706] },
  "niid-neo-n1l": { front: [2548, 5021], side: null, back: [2398, 4928] },
  "niid-neo-n2": { front: [2126.5, 4239], side: [1044, 2088], back: [2067, 4164] },
  "alpaka-flight-satchel": { front: [1905, 3680], side: null, back: [2082.5, 4054] },
  "alpaka-flight-sling-pro-2-5l": { front: [1998.5, 3877], side: null, back: [1872, 3938] },
  "aer-day-sling-4": { front: [1890.5, 3861], side: [1422, 2101], back: [2647.5, 5410] },
  "aer-pro-sling": { front: [2030.5, 3840], side: [750.5, 2693], back: [1577, 3387] },
  "aer-city-sling-3": { front: [3468, 6726], side: null, back: [3448, 7155] },
  "aer-travel-sling-2": { front: [1976.5, 3993], side: null, back: [1808, 3685] },
  "aer-street-sling": { front: [1004.5, 1904], side: [804.6, 1397], back: [889, 1907] },
  "aer-go-sling-2": { front: [2153.5, 4228], side: null, back: [2960, 6168] },
  "aer-go-pack-2": { front: [896, 1792], side: [922, 1534], back: [1036.5, 2086] },
  "db-weigh-lighter-backpack-25l": { front: [650.5, 1290], side: [515.5, 1121], back: [783, 1580] },
  "db-weigh-lighter-sling-10l": { front: [2017.5, 3851], side: [822, 1736], back: [2062.5, 4199] },
  "db-weigh-lighter-split-duffel-70l": { front: [810.5, 1621], side: null, back: [804, 1608] },
  "dsptch-unit-sling-bag": { front: [1021, 2009], side: null, back: [1097, 2230] },
  "dsptch-unit-shoulder-bag": { front: [1479.5, 2906], side: null, back: [982.5, 1994] },
  "cotopaxi-allpa-28l-travel-pack": { front: [733, 1388], side: [545.5, 1980], back: [812, 1601] },
  "cotopaxi-allpa-35l-travel-pack": { front: [759.5, 1464], side: [626.5, 1677], back: [800.5, 1623] },
  "cotopaxi-allpa-42l-travel-pack": { front: [856, 1592], side: null, back: [820, 1636] },
  "cotopaxi-allpa-18l-daypack": { front: [742.8, 1486], side: [449, 1299], back: [781.7, 1571] },
  "cotopaxi-allpa-26l-daypack": { front: [723, 1382], side: [1011.3, 1614], back: [876, 1616] },
  "cotopaxi-allpa-30l-gear-hauler-tote": { front: [1009.5, 2014], side: null, back: [958.7, 1927] },
  "cotopaxi-allpa-60l-gear-hauler-tote": { front: [1134.1, 2249], side: null, back: null },
  "goruck-bullet-ruck-classic-15l": { front: [754, 1689], side: [773, 1307], back: [954, 1734] },
  "goruck-bullet-ruck-double-compartment-18l": { front: [782, 1656], side: [988, 1631], back: [890.5, 1803] },
  "goruck-bullet-ruck-laptop-16l": { front: [784, 1649], side: [892, 1417], back: [848, 1650] },
  "goruck-gr0-x-pac-16l": { front: [951, 1930], side: [763, 1281], back: [985, 2026] },
  "goruck-gr1-21l": { front: [868, 1730], side: [795, 1379], back: [1000.5, 1933] },
  "goruck-gr1-26l": { front: [837, 1675], side: [750, 1332], back: [963, 1930] },
  "goruck-gr2-26l": { front: [917, 1842], side: [1299, 2015], back: [1005.5, 1998] },
  "goruck-gr2-34l": { front: [824, 1656], side: [984, 1709], back: [948, 1942] },
  "goruck-gr2-40l": { front: [773, 1548], side: [796, 1469], back: [788, 1580] },
  "goruck-gym-bag-38l": { front: [2350, 4680], side: [1277, 2542] },
  "peak-design-city-backpack-15l": { front: [842, 1624], side: [1071, 1575], back: [935, 1897] },
  "peak-design-city-backpack-22l": { front: [783, 1542], side: [555, 1333], back: [826, 1686] },
  "peak-design-travel-backpack-2-in-1-40l": { front: [854, 1613], side: [744, 1658], back: [767, 1590] },
  "peak-design-travel-backpack-20l": { front: [979, 1823], side: [504.5, 1500], back: [860.5, 1839] },
  "peak-design-travel-backpack-30l": { front: [818.5, 1637], side: [1117, 1769], back: [858.5, 1678] },
  "peak-design-travel-backpack-45l": { front: [807.5, 1621], side: [627.5, 1233], back: [853, 1647] },
  "peak-design-travel-duffel-35l": { front: [1797, 3670], side: [1165.5, 2277], back: [1668.5, 3340] },
  "peak-design-travel-duffel-50l": { front: [1817.5, 3594], side: [905.5, 1831] },
  "peak-design-travel-duffel-65l": { front: [1786.5, 3482], side: [1008.5, 1996], back: [1637.5, 3291] },
  "peak-design-travel-duffel-80l": { front: [1659, 3324], side: [876.5, 1756] },
  "bellroy-venture-sling-10l": { front: [3278.5, 6596], side: null, back: [2915, 5746] },
  "bellroy-venture-sling-9l": { front: [3116.5, 6239], side: null, back: [2604, 5946] },
  "bellroy-venture-sling-6l": { front: [3149.5, 6339], side: null, back: [2702, 5379] },
  "bellroy-venture-hip-pack-1-5l": { front: [3329.5, 6596], side: null, back: [2858.5, 5653] },
  "bellroy-venture-ready-sling-4l": { front: [3236, 6596], side: [797.8, 1650] },
  "bellroy-venture-ready-sling-2-5l": { front: [3355.5, 6596], side: null, back: [2365, 4933] },
  "bellroy-venture-travel-crossbody-3l": { front: [1678, 3371], side: null, back: [1605, 3382] },
  "bellroy-venture-messenger-16l": { front: [1388, 2776], side: null, back: [1328, 2658] },
  "bellroy-venture-messenger-22l": { front: [1399.5, 2797], side: null, back: [1407, 2815] },
  "peak-design-travel-duffelpack-65l": { front: [800, 1600], side: [578.9, 1158], back: [1034, 2079] },
  "peak-design-travel-weekender-25l": { front: [1323, 2822], side: [1409, 2171], back: [1518, 2851] },
  "troubadour-apex-backpack-4-0-22l": { front: [837, 1678], side: [565, 1681], back: [1003, 1988] },
  "troubadour-apex-slim-backpack-16l": { front: [801, 1593], side: [698, 1198], back: [1161, 2299] },
  "troubadour-apex-travel-backpack-33l": { front: [903, 1745], side: [1014, 1647], back: [798, 1674] },
  "bellroy-venture-ready-duffel-40l": { front: [1065, 2127], side: null, back: [1070, 2140] },
  "bellroy-venture-ready-duffel-55l": { front: [1071.5, 2138], side: null, back: [1165.5, 2365] },
  "bellroy-venture-grab-pack-27l": { front: [781.5, 1560], side: [1196.5, 1759], back: [809.5, 1565] },
  "bellroy-venture-hauler-pack-57l": { front: [698.5, 1406], side: [605.5, 1140], back: [774, 1491] },
  "bellroy-venture-travel-pack-26l": { front: [772.5, 1544], side: [796, 1319], back: [799.5, 1598] },
  "bellroy-lite-travel-pack-30l": { front: [864.5, 1763], side: null, back: [930, 1771] },
  "bellroy-lite-travel-pack-38l": { front: [882.5, 1789], side: [620.5, 1353], back: [968.5, 1896] },
  "bellroy-venture-ready-pack-26l": { front: [752.5, 1505], side: null, back: [776, 1570] },
  "daily-tote-16l": { front: [968, 1940], side: null, back: [1050, 2102] },
  "daily-tote-21l": { front: [1059, 2121], side: null, back: null, iso: null },
  "thule-aion-sling-2l": { front: [1956, 4013], side: null, back: [2079, 4094] },
  "thule-aion-duffel-35l": { front: [1486, 2935], side: null, back: [1615, 3162] },
  "thule-aion-travel-backpack-28l": { front: [830, 1661], side: null, back: [845, 1652] },
  "thule-aion-travel-backpack-40l": { front: [816, 1632], side: null, back: [790, 1579] },
  "tortuga-travel-backpack-34l": { front: [776, 1656], side: [1098, 1706], back: [910, 1705] },
  "tortuga-travel-backpack-40l": { front: [795, 1586], side: [1688, 2374], back: [824, 1621] },
  "aer-slim-pouch-2": { front: [2332.5, 4350], side: [593.2, 1192], back: [2025.2, 4401] },
  "aer-travel-kit-3": { front: [2032.8, 4143], side: [836.6, 1666], back: [1937.9, 3913] },
  "aer-travel-kit-3-small": { front: [2292, 4759], side: [960, 1887], back: [2475.2, 4760] },
  "alpaka-elements-tech-case-max": { front: [1773.4, 3820], side: null, back: [2158, 4086] },
  "alpaka-elements-tech-case-mini": { front: [2117.5, 4430], side: null, back: [2361.1, 4509] },
  "pioneer-carry-panda-pack-xl": { front: [965.1, 1927], side: [996.6, 1644], back: [1079, 2092] },
  "pioneer-carry-threshold-pack": { front: [868.2, 1747], side: [925.7, 1439], back: [914.9, 1833] },
  "pioneer-carry-duration-pack": { front: [904.6, 1772], side: [1119.2, 2088], back: [1082.6, 2178] },
  "pioneer-carry-savant-pack": { front: [901.3, 1728], side: [881.9, 1469], back: [1042.4, 2005] },
  "peak-design-everyday-backpack-20l": { front: [1008, 1950], side: [690, 1255], back: [979, 1966] },
  "peak-design-everyday-backpack-30l": { front: [962, 2040], side: [766, 1356], back: [938, 1872] },
  "peak-design-everyday-backpack-zip-15l": { front: [810, 1616], side: [716, 1240], back: [1146, 1887] },
  "peak-design-everyday-backpack-zip-20l": { front: [782, 1562], side: [783, 1306], back: [1182, 1921] },
  "peak-design-everyday-messenger-13l": { front: [1668, 3374], side: [867, 2348], back: [1740, 3539] },
  "peak-design-everyday-sling-3l": { front: [1978, 3958], side: [918, 2249], back: [2042, 4115] },
  "peak-design-everyday-sling-6l": { front: [1804, 3622], side: [834, 1830], back: [1763, 3488] },
  "peak-design-everyday-sling-10l": { front: [1970, 3933], side: [947, 2033], back: [1940, 3829] },
  "peak-design-everyday-tote-15l": { front: [908, 1855], side: [678, 1581] },
  "peak-design-everyday-totepack-20l": { front: [825, 1687], side: [522, 1403], back: [916, 1875] },
  "peak-design-city-sling-2l": { front: [2240, 4691], side: null, back: [2457, 4843] },
  "able-carry-max-backpack-30l": { front: [779, 1548], side: [908, 1475], back: [1164, 2227] },
  "able-carry-max-backpack-32l": { front: [796, 1553], side: [896, 1529], back: [1189, 2368] },
  "bellroy-tech-kit": { front: [2209.7, 4986], side: null, back: null },
  "bellroy-tech-kit-compact": { front: [1796, 4101], side: null, back: null },
  "bellroy-lite-tech-kit": { front: [1788.3, 3578], side: null, back: null },
  "alpaka-traverse-backpack-30l": { front: [892, 1707], side: [644, 2327], back: [968, 1876] },
  "alpaka-traverse-backpack-38l": { front: [894, 1829], side: null, back: null },
  "bellroy-classic-messenger-13l": { front: [1211.5, 2506], side: [847.9, 2383], back: [1298.5, 2533] },
  "bellroy-classic-messenger-6l": { front: [1124.2, 2249], side: [792.9, 1972], back: [1112.2, 2223] },
  "bellroy-classic-messenger-gaming-edition-8l": { front: [1280.2, 2561], side: [819.6, 2291], back: [1312.6, 2613] },
  "bellroy-transit-sling-5l": { front: [2238.1, 4200], side: null, back: [2070.4, 4491] },
  "bellroy-transit-travel-pack-pro": { front: [808.5, 1669], side: [966.1, 1605], back: [855.4, 1650] },
  "bellroy-transit-workpack-20l": { front: [770.6, 1582], side: [889.7, 1437], back: [867, 1661] },
  "bellroy-transit-workpack-26l": { front: [778.3, 1607], side: null, back: [801.1, 1560] },
  "bellroy-transit-workpack-pro-22l": { front: [775.1, 1556], side: null, back: [801, 1589] },
  "bellroy-transit-workpack-pro-28l": { front: [759.8, 1555], side: null, back: [829.8, 1646] },
  "thule-subterra-2-backpack-21l": { front: [799, 1591], side: null, back: [782, 1592] },
  "thule-subterra-2-backpack-27l": { front: [843, 1684], side: null, back: [825, 1617] },
  "thule-subterra-2-convertible-carry-on-40l": { front: [875, 1726], side: null, back: [871, 1770] },
  "thule-subterra-2-travel-backpack-26l": { front: [879, 1755], side: null, back: [816, 1634] },
  "minaal-crossbody-2-0": { front: [2933.9, 5866], side: null, back: [2160.7, 4321] },
  "tomtoc-aviator-t33-1-5l": { front: [2336, 4893], side: null, back: [2851.4, 6190] },
  "tomtoc-aviator-t33-2-5l": { front: [2069.4, 4055], side: null, back: [2324.5, 4646] },
  "tomtoc-aviator-t33-3-5l": { front: [3298.6, 6500], side: null, back: null },
  "tomtoc-aviator-t35-1-5l": { front: [2298, 4739], side: null, back: [2107.6, 3963] },
  "tomtoc-aviator-t35-2-5l": { front: [2652, 5356], side: null, back: [2253.9, 4339] },
  "tomtoc-aviator-t35-3-5l": { front: [2512.7, 5216], side: null, back: [2201.5, 4218] },
  "tomtoc-aviator-t37-1-3l": { front: [1174.5, 2185], side: [506.1, 1553], back: [1184.1, 2474] },
  "tomtoc-urbanex-t77-22l": { front: [786.3, 1634], side: null, back: [1148.3, 2360] },
  "tomtoc-urbanex-t77-26l": { front: [768.4, 1546], side: null, back: [1163.7, 2315] },
  "patagonia-black-hole-duffel-100l": { front: [1249, 2500], side: null, back: [1247, 2500] },
  "patagonia-black-hole-duffel-40l": { front: [1250, 2500], side: [1114, 2230], back: [1250, 2500] },
  "patagonia-black-hole-duffel-55l": { front: [1249, 2500], side: null, back: [1249, 2500] },
  "patagonia-black-hole-duffel-70l": { front: [1249, 2500], side: null, back: [1249, 2500] },
  "patagonia-black-hole-micro-mlc-22l": { front: [842, 1687], side: [534, 1398], back: [924, 1854] },
  "patagonia-black-hole-mini-mlc-30l": { front: [804, 1721], side: [606, 1710], back: [910, 1873] },
  "patagonia-black-hole-mlc-45l": { front: [907, 1821], side: [595, 1483], back: [1152, 2200] },
  "patagonia-black-hole-pack-25l": { front: [786, 1688], side: [550, 1503], back: [835, 1802] },
  "patagonia-black-hole-pack-32l": { front: [899, 1801], side: [785, 1750], back: [842, 1755] },
  "codeofbell-annex-liner-ii": { front: [1610, 3262], side: null, back: [1500, 3167] },
  "cotopaxi-allpa-50l-adventure-travel-pack": { front: [721, 1446], side: [652, 1514], back: [845, 1589] },
  "db-weigh-lighter-helmet-bag-32l": { front: [455, 909], side: null, back: [465, 928] },
  "matador-30l-packable-duffel": { front: [372, 741], side: null, back: [585, 1172] },
  "matador-freefly-packable-duffle": { front: [555, 1111], side: [262, 523], back: [555, 1112] },
  "matador-x-carryology-edx-ultra-messenger": { front: [573, 1147], side: [210, 389], back: [577, 1149] },
  "piorama-delta": { front: [460, 929], side: [290, 774], back: [920, 1852] },
  "piorama-delta-expanded": { front: [345, 701], side: [295, 820], back: [740, 1481] },
  "osprey-daylite-13l": { front: [696.6, 1383], side: null, back: [859.4, 1678] },
  "osprey-daylite-carry-on-travel-pack-35l": { front: [944, 1864], side: [1378.3, 2063], back: [890.2, 1785] },
  "osprey-daylite-carry-on-travel-pack-44l": { front: [925.3, 1862], side: [1366.5, 2061] },
  "osprey-daylite-duffel-30l": { front: [1650.2, 3343], side: null, back: [1652.1, 3303] },
  "osprey-daylite-duffel-45l": { front: [1738.2, 3513], side: null, back: [1676, 3344] },
  "osprey-daylite-duffel-60l": { front: [1716.2, 3438], side: null, back: [1714.2, 3421] },
  "osprey-daylite-expandable-travel-pack-26-6": { front: [886.2, 1799], side: null, back: [960.6, 1905] },
  "osprey-daylite-plus-20l": { front: [765.7, 1490], side: null, back: [696.9, 1447] },
  "osprey-daylite-sling": { front: [518.2, 1183], side: null, back: [1004.2, 1461] },
  "osprey-fairview-40": { front: [913, 1734], side: null, back: null },
  "osprey-fairview-70": { front: [818, 1591], side: null, back: null },
  "osprey-farpoint-40": { front: [900, 1737], side: null, back: null },
  "osprey-farpoint-55": { front: [871, 1740], side: null, back: null },
  "osprey-farpoint-70": { front: [816, 1586], side: null, back: null },
  "osprey-sojourn-porter-30l": { front: [917, 1765], side: null, back: null },
  "osprey-sojourn-porter-46l": { front: [886, 1724], side: null, back: null },
  "osprey-sojourn-porter-65l": { front: [817, 1615], side: null, back: null },
  "osprey-transporter-expandable-travel-pack-26-6": { front: [854, 1668], side: [683, 1761], back: [1169, 2207] },
  "osprey-transporter-travel-pack-36": { front: [972, 1888], side: null, back: null },
  "osprey-transporter-travel-pack-44": { front: [913, 1759], side: null, back: null },
  "piorama-adjustable-bag-a10": { front: [325, 650], side: null, back: null },
  "piorama-adjustable-bag-a10-46l": { front: null, side: null, back: null },
  "piorama-adjustable-bag-a10-62l": { front: null, side: null, back: null },
  "piorama-adjustable-bag-a10-backpack": { front: [299, 582], side: [498, 777], back: [301, 607] },
  "aer-day-pack-3": { front: [358.4, 694], side: [234.6, 710], back: [348.1, 710] },
  "aer-duffel-pack-3": { front: [168, 338], side: [252, 385], back: [172.5, 345] },
  "aer-fit-pack-3": { front: [359, 688], side: [270.8, 862], back: [346.6, 704] },
  "aer-flight-pack-3": { front: [469.9, 832], side: [215.6, 757], back: [360.9, 836] },
  "aer-go-duffel-2": { front: [248, 477], side: [137, 285], back: [235, 484] },
  "aer-go-tote-2": { front: [279.5, 559], side: [194.9, 390], back: [282.7, 565] },
  "aer-pro-pack-24l": { front: [336.6, 673], side: [241, 747], back: [348.6, 702] },
  "aer-slim-pack-2": { front: [335.6, 669], side: [161.6, 585], back: [330.4, 658] },
  "aer-tech-pack-3": { front: [358.5, 690], side: [257.6, 737], back: [354.1, 728] },
  "aer-travel-weekender": { front: [264, 522], side: [146, 312], back: [265, 535] },
  "bellroy-classic-backpack-20l": { front: [515, 1038], side: null, back: [530, 1064] },
  "bellroy-classic-daypack-21l": { front: [565, 1127], side: null, back: [553, 1113] },
  "bellroy-classic-rolltop-26l": { front: [633, 1264], side: null, back: [591, 1189] },
  "bellroy-classic-sling-3l": { front: [654, 1308], side: null, back: null },
  "bellroy-classic-sling-5l": { front: [655, 1312], side: null, back: null },
  "bellroy-classic-sling-7l": { front: [706, 1412], side: null, back: null },
  "bellroy-classic-tote-16l": { front: [829, 1620], side: null, back: [790, 1620] },
  "bellroy-tokyo-side-bag-1l": { front: [556.7, 1081], side: null, back: [514.1, 1079] },
  "bellroy-tokyo-tote-15l": { front: [970, 1923], side: null, back: [951, 1897] },
  "bellroy-tokyo-totepack-20l": { front: [1043.7, 1967], side: null, back: [957, 1863] },
  "bellroy-tokyo-totepack-compact-14l": { front: [914.7, 1905], side: null, back: [990.2, 1876] },
  "bellroy-tokyo-work-bag-20l": { front: [855.1, 1701], side: null, back: [863.8, 1741] },
  "able-carry-daily-backpack-20l": { front: [282, 596], side: null, back: [307, 589] },
  "black-ember-citadel-h2-25l": { front: [260, 507], side: [267, 1011], back: [372, 766] },
  "black-ember-citadel-r3-20": { front: [252, 510], side: [153, 626], back: [272, 544] },
  "black-ember-citadel-r3-25": { front: [289, 553], side: [208, 747], back: [301, 619] },
  "black-ember-forge-30": { front: [361, 863], side: [261, 830], back: [495, 882] },
  "black-ember-forge-40": { front: [318, 752], side: [232, 810], back: [421, 760] },
  "black-ember-forge-sb": { front: [370, 739], side: [147, 293], back: [474, 948] },
  "black-ember-grip-sling-06": { front: [408, 813], side: [186, 1011], back: [397, 806] },
  "black-ember-grip-sling-09": { front: [417, 889], side: [209, 1098] },
  "black-ember-grip-sling-12": { front: [418, 767], side: null, back: null },
  "boundary-supply-errant-mkii-x-pac-20l": { front: [485, 975], side: [306, 881], back: [518, 1023] },
  "codeofbell-annex-case-ii": { front: [686, 1385], side: [103, 214], back: [250, 501] },
  "codeofbell-x-pak-evo": { front: [250, 525], side: [218, 435], back: [311, 572] },
  "codeofbell-x-pak-sport": { front: [176, 395], side: [188, 450], back: [216, 432] },
  "codeofbell-x-pod-ii": { front: [503, 910], side: [268, 825], back: [554, 1020] },
  "dsptch-cinch-tote-25l": { front: [874, 1686], side: [472, 1096], back: [829, 1732] },
  "dsptch-corpsware-market-tote-20l": { front: [587, 1174], side: [240, 449], back: [309, 618] },
  "evergoods-civic-access-sling-2l": { front: [708, 1429], side: null, back: [869, 1975] },
  "evergoods-mountain-hip-pack-3-5l": { front: [702, 1408], side: null, back: [673, 1496] },
  "alpaka-bravo-backpack-23l": { front: [319, 640], side: [229, 790], back: [349, 700] },
  "alpaka-bravo-brief-14": { front: [429, 820], side: null, back: [400, 838] },
  "alpaka-bravo-brief-16": { front: [292, 574], side: null, back: [375, 783] },
  "alpaka-bravo-sling-max-v2": { front: [397, 796], side: [176, 370], back: [369, 742] },
  "alpaka-bravo-tote-v2-12l": { front: [380, 768], side: null, back: [360, 730] },
  "alpaka-bravo-tote-v2-14l": { front: [362, 720], side: null, back: [351, 705] },
  "alpaka-bravo-totepack": { front: [446, 900], side: [270, 560], back: [478, 940] },
  "alpaka-flow-satchel-10l": { front: [608, 1210], side: [286, 730], back: [599, 1210] },
  "alpaka-flow-satchel-2l": { front: [228, 460], side: null, back: [393, 780] },
  "alpaka-flow-satchel-4l": { front: [287, 548], side: null, back: [399, 798] },
  "alpaka-flow-totepack": { front: [321, 642], side: null, back: [333, 680] },
  "alpaka-metro-backpack-12l": { front: [259, 518], side: [249, 875], back: [354, 666] },
  "alpaka-metro-backpack-pro-v2": { front: [158, 318], side: [267, 664], back: [327, 660] },
  "alpaka-metro-crossbody": { front: [244, 484], side: null, back: [346, 580] },
  "alpaka-metro-sling-max": { front: [361, 722], side: null, back: [276, 550] },
  "alpaka-metro-sling-v2": { front: [264, 531], side: null, back: [256, 514] },
  "aer-cable-kit-3": { front: [500, 932], side: [190, 380], back: [427, 948] },
  "aer-gym-tote-2": { front: [365, 737], side: [178, 355], back: [373, 746] },
  "aer-pro-brief": { front: [434, 865], side: [139, 362], back: [437, 873] },
  "aer-simple-pouch": { front: [207, 433], side: [34, 68], back: [222, 429] },
  "aer-simple-tote": { front: [284, 565], side: [140, 265], back: [280, 560] },
  "aer-tech-brief": { front: [493, 967], side: [201, 403], back: [463, 949] },
  "aer-tech-sling-3": { front: [439, 865], side: [232, 369], back: [449, 881] },
  "gossamer-gear-aero-jet": { front: [410, 811], side: null, back: [477, 964] },
  "gossamer-gear-piku-sling": { front: [228, 457], side: null, back: [555, 1061] },
  "heimplanet-carry-essentials-commuter-pack-18l": { front: [376, 748], side: [702, 1071], back: [539, 1067] },
  "heimplanet-transit-line-daypack-24l": { front: [560, 1126], side: [425, 1323], back: [743, 1539] },
  "tomtoc-explorer-t21-10l": { front: [746, 1508], side: null, back: [521, 1042] },
  "tomtoc-navigator-t24-7l": { front: [241, 502], side: null, back: [250, 483] },
  "tomtoc-techpack-t73-x-pac-28l": { front: [196, 394], side: [129, 323], back: [238, 485] },
  "tomtoc-urbanex-t30-10l": { front: [251, 494], side: [174, 439], back: [222, 629] },
  "tomtoc-wander-t26-5-5l": { front: [296, 596], side: null, back: [578, 1156] },
  "waterfield-shinjuku-laptop-backpack": { front: [325, 651], side: null, back: [260, 664] },
  "waterfield-shinjuku-sling": { front: [377, 872], side: null, back: [624, 1391] },
  "waterfield-tech-folio-backpack": { front: [408, 773], side: [180, 657], back: [344, 690] },
  "waterfield-traverse-sling": { front: [500, 996], side: null, back: [541, 980] },
  "black-ember-kompak": { front: [228, 562], side: null, back: null },
  "black-ember-tkx": { front: [155, 469], side: null, back: null },
  "boundary-supply-arris-hauler-35l": { front: [619, 1227], side: [809, 1251], back: [628, 1242] },
  "boundary-supply-rift-sling-4-5l": { front: [512, 1040], side: null, back: [502, 1004] },
  "fyro-citta-backpack-18l": { front: [196, 391], side: [148, 368], back: [242, 488] },
  "moment-everything-backpack-17l": { front: [1170, 2252], side: [691, 2292], back: [1030, 2071] },
  "moment-everything-travel-pack-28l": { front: [275, 554], side: [182, 407], back: [284, 559] },
  "mystery-ranch-2-day-assault": { front: [550, 1101], side: [414, 1266], back: [550, 1100] },
  "mystery-ranch-mission-rover-45": { front: [572, 1052], side: [422, 1194], back: [512, 1097] },
  "mystery-ranch-rip-ruck-15": { front: [489, 977], side: [365, 1012], back: [517, 1019] },
  "mystery-ranch-rip-ruck-32": { front: [592, 1184], side: [452, 1337], back: [559, 1078] },
  "rework-outbound-travel-pack-30l": { front: [333, 666], side: [405, 648], back: [320, 642] },
  "rework-toshi-sling-2-5l-v2": { front: [672, 1323], side: null, back: [458, 917] },
  "rework-toshi-sling-5l-v2": { front: [705, 1410], side: [368, 735], back: [358, 716] },
  "topo-designs-commuter-backpack-25l": { front: [489, 990], side: null, back: [552, 1107] },
  "topo-designs-daypack-classic-21-6l": { front: [519, 1036], side: [458, 746], back: [505, 1034] },
  "topo-designs-global-pro-backpack-24l": { front: [272, 544], side: [182, 482], back: [273, 538] },
  "topo-designs-klettersack-25l": { front: [515, 1037], side: null, back: [540, 1069] },
  "topo-designs-rover-pack-classic-20l": { front: [522, 1036], side: null, back: [528, 1058] },
  "topo-designs-rover-pack-mini-10l": { front: [424, 848], side: [808, 1286], back: [434, 867] },
  "topo-designs-rover-pack-tech-24-3l": { front: [510, 1015], side: null, back: [548, 1276] },
  "able-carry-core-sling-mini": { front: [456, 960], side: [438, 875], back: [900, 1782] },
  "arcteryx-verro-20-backpack": { front: [454, 927], side: [280, 485], back: [270, 539] },
  "bagsmart-blast-38l": { front: [370, 747], side: null, back: [295, 603] },
  "bagsmart-blast-pro-40l": { front: [396, 834], side: [270, 452], back: [239, 496] },
  "ctactical-ct5-neo-sling": { front: [645, 1296], side: [344, 624], back: [599, 1265] },
  "evergoods-civic-access-sling-1l": { front: [716, 1572], side: null, back: [698, 1427] },
  "evergoods-element-weathershed-22l": { front: [577, 1153], side: [59, 149], back: [538, 1077] },
  "mission-workshop-rhake-ls": { front: [384, 764], side: [205, 666], back: [440, 866] },
  "mission-workshop-spar-ultra-8l": { front: [343, 686], side: [306, 904], back: [411, 900] },
  "orbitkey-urban-sling-mini-2l": { front: [518, 938], side: [409, 1246], back: [385, 716] },
  "osprey-transporter-roll-top-pack-30l": { front: [330, 659], side: null, back: [498, 775] },
  "patagonia-atom-sling-8l": { front: [401, 1028], side: [149, 427], back: [202, 423] },
  "tortuga-expandable-backpack": { front: [234, 455], side: [298, 953], back: [628, 1247] },
  "tortuga-travel-backpack-lite-40l": { front: [249, 511], side: [1044, 1539], back: [586, 1208] },
  "dsptch-gym-work-pack-ballistic-nylon": { front: [549, 1100], side: [515, 1557], back: [555, 1156] },
  "dsptch-mono-sling": { front: [325, 649], side: [300, 1248], back: [448, 1283] },
  "dsptch-rollpack-rnd-edition": { front: [685, 1342], side: [1020, 1451], back: [618, 1387] },
  "dsptch-ruckpack": { front: [548, 1096], side: [435, 1259], back: [543, 1087] },
  "dsptch-slingpack-small": { front: [313, 626], side: [274, 549], back: [306, 644] },
  "fjallraven-farden-carry-on-pack-42": { front: [552, 1149], side: [92, 251], back: [598, 1164] },
  "fjallraven-raven-20": { front: [431, 863], side: [265, 415], back: [431, 861] },
  "fjallraven-raven-28": { front: [471, 943], side: [314, 507], back: [456, 912] },
  "fjallraven-skule-28": { front: [460, 922], side: [863, 1263], back: [413, 814] },
  "tom-bihn-aeronaut-30": { front: [926, 1843], side: [187, 371], back: [609, 1224] },
  "tom-bihn-pilot": { front: [677, 1354], side: null, back: [464, 935] },
  "tom-bihn-side-effect": { front: [981, 2003], side: null, back: [468, 939] },
  "tom-bihn-side-hustle": { front: [822, 1727], side: null, back: [789, 1581] },
  "tom-bihn-smart-alec-2": { front: [446, 891], side: null, back: [449, 899] },
  "tom-bihn-synapse-25": { front: [473, 974], side: [534, 849], back: [633, 1252] },
  "tom-bihn-synik-22": { front: [443, 887], side: [160, 405], back: [670, 1299] },
  "tom-bihn-synik-26": { front: [508, 1016], side: null, back: [281, 553] },
  "tom-bihn-techonaut-45": { front: [152, 310], side: [206, 351], back: [189, 363] },
  "pioneer-carry-safari-sling": { front: [1342, 2296], side: null, back: [1196, 2296] },
  "pioneer-carry-commuter-zip-wallet": { front: [2267.2, 4530], side: null, back: [2262.8, 4530] },
  "pioneer-carry-global-pouch": { front: [1617.5, 3233], side: null, back: null },
  "pioneer-carry-global-pouch-raide": { front: [1962.7, 3690], side: [898.2, 1585] },
  "heimplanet-transit-line-travel-pack-28l": { front: [1142, 2244], side: [1576, 2504], back: [1380, 2746] },
  "bellroy-lite-sling-7l": { front: [2655, 5355], side: [1722, 3220], back: [2690, 5470] },
  "bellroy-lite-sling-mini-4l": { front: [2688, 5442], side: [1644, 4956], back: [3300, 5856] },
  "evergoods-transit-duffel-35l": { front: [1934.7, 3975], side: [1893.2, 3825], back: [2040, 3975] },
  "evergoods-transit-duffel-25l": { front: [2217.8, 4692], side: [1695.9, 3510], back: [2308.5, 4362] },
  "able-carry-core-sling": { front: [2117.2, 4224], side: [1335.9, 2700], back: [2132.1, 4206] },
  "matador-45l-global-travel-pack": { front: [1254, 2548], side: null, back: [1520, 3144] },
  "tortuga-daypack-pro": { front: [1841.2, 3612], side: [2441.4, 3822], back: [1740.2, 3540] },
  "tortuga-daily-carry-pro": { front: [1425.1, 2856], side: [1116, 2954], back: [1489, 2908] },
  "matador-35l-global-travel-pack": { front: [1400, 2800], side: [1760.8, 2828], back: [2050, 3800] },
  "peak-design-outdoor-backpack-18l": { front: [1430, 2871], side: null, back: [1584, 3204] },
  "peak-design-outdoor-backpack-25l": { front: [1400, 2800], side: null, back: [1498.5, 3096] },
  "peak-design-outdoor-backpack-45l": { front: [1453.5, 2916], side: null, back: [1467, 2988] },
  "bellroy-lite-daypack-20l": { front: [1260, 2570], side: null, back: [1490, 2990] },
  "bellroy-lite-ready-pack-18l": { front: [1245, 2490], side: null, back: [1430, 2880] },
  "nomatic-system-travel-backpack-31l": { front: [1392, 2800], side: [1146, 3900], back: [1920, 3900] },
  "goruck-gr3-45l": { front: [1556, 3200], side: null, back: [1692, 3400] },
  "alpaka-elements-backpack-pro-24l": { front: [1576, 3200], side: [884, 2856] },
  "evergoods-civic-daily-tote-24l": { front: [1136, 2280], side: [771, 1560], back: [1812, 3636] },
  "topo-designs-global-travel-bag-30l": { front: [1710, 3390], side: [905, 2070], back: [1315, 2795] },
  "peak-design-outdoor-sling-7l": { front: [2180, 4365], side: null, back: [2395, 4725] },
  "peak-design-outdoor-sling-4l": { front: [2090, 4380], side: null, back: [1920, 3860] },
  "peak-design-outdoor-sling-2l": { front: [2095, 4160], side: null, back: [2255, 4440] },
  "alpaka-essential-backpack-16l": { front: [1902, 3918], side: null, back: [1890, 3768] },
  "alpaka-essential-backpack-pro-22l": { front: [1428, 2940], side: [935, 2515], back: [1914, 3864] },
  "tom-bihn-bixi": { front: [1715, 3451], side: [861, 2409], back: [2106, 4104] },
  "tom-bihn-luminary-15": { front: [1305, 2610], side: [1080, 2250], back: [2040, 4077] },
  "aer-travel-pack-4-remix": { front: [1532, 3060], side: [1004, 3244], back: [1528, 3072] },
  "six-moon-designs-all-day-carry-v2-35l": { front: [1588, 3176], side: [788, 3288], back: [1380, 2875] },
  "six-moon-designs-all-day-carry-v2-45l": { front: [1704, 3284], side: [940, 3675], back: [1390, 2965] },
  "tomtoc-light-t12-accessory-pouch-1l": { front: [2430, 4344], side: [1050, 2106] },
  "tomtoc-light-t12-accessory-pouch-1-8l": { front: [2358, 4356], side: [945, 2005], back: [1974, 4344] },
  "tomtoc-terra-a27-portable-pouch": { front: [2268, 4344], side: [1288, 2583] },
  "tomtoc-navigator-t66-liteway-28l": { front: [1600, 3190], side: null, back: [1530, 3045] },
  "tomtoc-navigator-t66-liteway-40l": { front: [1420, 2795], side: null, back: null },
  "tomtoc-navigator-t67-38l": { front: [1525, 2995], side: [1755, 2835], back: [1555, 3060] },
  "bagsmart-blast-4-5l-hanging-toiletry-bag": { front: [2148, 4374], side: null, back: [2100, 4134] },
  "bagsmart-faro-29l": { front: [1440, 3000], side: [814, 1749], back: [1500, 3150] },
  "bagsmart-blast-28l": { front: [1255, 2580], side: [735, 1435], back: [1464, 3042] },
  "bagsmart-faro-light-backpack-0-5": { front: [1380, 2796], side: null, back: [1320, 2664] },
  "nomatic-system-travel-backpack-41l": { front: [1340, 2680], side: [1020, 3220], back: [1315, 2720] },
  "nomatic-system-hybrid-sling-3l": { front: [2090, 4185], side: null, back: [2070, 4185] },
  "nomatic-travel-duffel-bag-40l": { front: [1455, 2910], side: [2060, 3030], back: [1810, 3240] },
  "nomatic-travel-pouch-0-4l": { front: [1554, 3360], side: null, back: [1944, 4302] },
  "pioneer-carry-global-pouch-xl": { front: [2379, 4698], side: [1326, 2664], back: [2390, 4695] },
};

/** The views a set's `BODY_CENTRES` row declares it does not have. */
export const absentViews = (centres: (typeof BODY_CENTRES)[string] | undefined): View[] =>
  (["front", "side", "back", "iso"] as const).filter((view) => centres?.[view] === null);

/**
 * Throws unless the set has a middle for this `view`, measured on a drawing of this width and inside it. The ¾ view has
 * no width line, so needs none.
 */
export function checkBodyCentre(
  centres: Partial<Record<View, BodyCentre | null>> | undefined,
  view: View,
  width: number,
): void {
  if (view === "iso") return;
  const centre = centres?.[view];
  if (!centre) throw new Error(`the ${view} view has no body centre in BODY_CENTRES`);
  if (centre[1] !== width) {
    throw new Error(`the ${view} view's body centre was measured at width ${centre[1]}, not ${width}: remeasure it`);
  }
  if (!(centre[0] > 0 && centre[0] < width)) {
    throw new Error(`the ${view} view's body centre ${centre[0]} must lie within 0-${width}`);
  }
}

/** A front view's body, `[left, right]`, in units from the viewBox's left edge. */
export type BodyEdges = readonly [left: number, right: number];

/**
 * The left and right edges of the body in the front view of every bag wider than tall, whose width is what its drawing
 * is scaled by. They are the bag's body where the maker would measure it, by the rules of `BODY_CENTRES`. A tilted
 * bag's are read with the drawing turned level, so they can lie outside its frame.
 */
export const BODY_EDGES: Readonly<Record<string, BodyEdges>> = {
  "able-carry-core-sling-plus": [34, 1312],
  "aer-city-sling-3": [894, 6048],
  "aer-day-sling-4": [100, 3681],
  "aer-day-sling-4-max-ultra": [22, 880],
  "aer-go-sling-2": [216, 4091],
  "aer-pro-sling": [267, 3789],
  "aer-slim-pouch-2": [335, 4323],
  "aer-travel-kit-3": [27, 4025],
  "aer-travel-kit-3-small": [26, 4582],
  "aer-travel-sling-2": [106, 3847],
  "alpaka-elements-tech-case-max": [30, 3522],
  "alpaka-elements-tech-case-mini": [26, 4206],
  "alpaka-flight-pouch": [978, 5332],
  "alpaka-flight-pouch-pro": [294, 4558],
  "alpaka-flight-satchel": [260, 3550],
  "alpaka-flight-sling-1l": [142, 3771],
  "alpaka-flight-sling-2l": [80, 3779],
  "alpaka-flight-sling-pro-2-5l": [188, 3809],
  "alpaka-flight-tote-l": [29, 1729],
  "alpaka-flight-tote-m": [31, 1725],
  "alpaka-momentum-duffel": [49, 773],
  "alpaka-momentum-sling": [22, 629],
  "alpaka-pivot-duffel-28l": [40, 1044],
  "bellroy-lite-tech-kit": [30, 3547],
  "bellroy-tech-kit": [30, 4394],
  "bellroy-tech-kit-compact": [30, 3563],
  "bellroy-venture-hip-pack-1-5l": [1376, 5290],
  "bellroy-venture-messenger-16l": [251, 2524],
  "bellroy-venture-messenger-22l": [40, 2759],
  "bellroy-venture-ready-duffel-40l": [34, 2096],
  "bellroy-venture-ready-duffel-55l": [35, 2108],
  "bellroy-venture-ready-sling-2-5l": [1498, 5230],
  "bellroy-venture-ready-sling-4l": [1117, 5343],
  "bellroy-venture-sling-10l": [1329, 5249],
  "bellroy-venture-sling-6l": [1358, 4944],
  "bellroy-venture-sling-9l": [1140, 5105],
  "bellroy-venture-travel-crossbody-3l": [392, 2964],
  "carryology-essentials-sling": [135, 1470],
  "cotopaxi-allpa-30l-gear-hauler-tote": [115, 1904],
  "cotopaxi-allpa-60l-gear-hauler-tote": [91, 2178],
  "daily-tote-16l": [63, 1873],
  "daily-tote-21l": [62, 2056],
  "db-weigh-lighter-sling-10l": [267, 3768],
  "dsptch-unit-shoulder-bag": [370, 2591],
  "dsptch-unit-sling-bag": [-259, 2305],
  "evergoods-civic-access-pouch-0-5l": [1404, 8899],
  "evergoods-civic-access-pouch-1l": [38, 4488],
  "evergoods-civic-access-pouch-2l": [19, 4255],
  "fyro-citta-sling-1l": [133, 1031],
  "fyro-citta-sling-3l": [89, 980],
  "goruck-gym-bag-38l": [113, 4587],
  "mokobara-briefcase": [28, 749],
  "moment-everything-sling-4l": [152, 1155],
  "niid-neo-n1l": [217, 4879],
  "niid-neo-n2": [162, 4091],
  "peak-design-city-sling-2l": [438, 4014],
  "peak-design-everyday-messenger-13l": [128, 3208],
  "peak-design-everyday-sling-10l": [34, 3898],
  "peak-design-everyday-sling-3l": [31, 3927],
  "peak-design-everyday-sling-6l": [33, 3589],
  "peak-design-everyday-tote-15l": [83, 1748],
  "peak-design-travel-duffel-35l": [49, 3545],
  "peak-design-travel-duffel-50l": [276, 3359],
  "peak-design-travel-duffel-65l": [165, 3408],
  "peak-design-travel-duffel-80l": [33, 3285],
  "peak-design-travel-weekender-25l": [78, 2568],
  "pioneer-carry-a4u-sling-2-0": [142, 893],
  "rework-toshi-sling-6l-v2": [14, 1291],
  "thule-aion-duffel-35l": [240, 2740],
  "thule-aion-sling-2l": [361, 3549],
  "tomtoc-explorer-t21-s": [100, 614],
  "bellroy-classic-messenger-13l": [157, 2266],
  "bellroy-classic-messenger-6l": [28, 2222],
  "bellroy-classic-messenger-gaming-edition-8l": [29, 2533],
  "bellroy-transit-sling-5l": [461, 4015],
  "minaal-crossbody-2-0": [681, 5186],
  "tomtoc-aviator-t33-1-5l": [715, 3964],
  "tomtoc-aviator-t33-2-5l": [663, 3493],
  "tomtoc-aviator-t33-3-5l": [1014, 5597],
  "tomtoc-aviator-t35-1-5l": [784, 3812],
  "tomtoc-aviator-t35-2-5l": [905, 4399],
  "tomtoc-aviator-t35-3-5l": [730, 4297],
  "patagonia-black-hole-duffel-100l": [51, 2421],
  "patagonia-black-hole-duffel-40l": [50, 2450],
  "patagonia-black-hole-duffel-55l": [51, 2449],
  "patagonia-black-hole-duffel-70l": [51, 2449],
  "codeofbell-annex-liner-ii": [209, 3024],
  "matador-30l-packable-duffel": [37, 710],
  "matador-freefly-packable-duffle": [26, 1086],
  "matador-x-carryology-edx-ultra-messenger": [12, 1135],
  "osprey-daylite-duffel-30l": [31, 3271],
  "osprey-daylite-duffel-45l": [32, 3442],
  "osprey-daylite-duffel-60l": [32, 3398],
  "piorama-adjustable-bag-a10": [32, 617],
  "aer-go-duffel-2": [33, 461.5],
  "aer-travel-weekender": [46, 481],
  "bellroy-classic-sling-3l": [236, 1072],
  "bellroy-classic-sling-5l": [232, 1079],
  "bellroy-classic-sling-7l": [215, 1197],
  "bellroy-classic-tote-16l": [205, 1453],
  "bellroy-tokyo-side-bag-1l": [67, 1051],
  "bellroy-tokyo-tote-15l": [103, 1836],
  "bellroy-tokyo-work-bag-20l": [69, 1646],
  "black-ember-forge-sb": [26, 714],
  "black-ember-grip-sling-06": [98, 717],
  "black-ember-grip-sling-09": [119, 716],
  "black-ember-grip-sling-12": [87, 749],
  "codeofbell-annex-case-ii": [60, 1311],
  "codeofbell-x-pod-ii": [255, 750],
  "dsptch-cinch-tote-25l": [155, 1592],
  "dsptch-corpsware-market-tote-20l": [25, 1149],
  "evergoods-civic-access-sling-2l": [46, 1371],
  "evergoods-mountain-hip-pack-3-5l": [57, 1347],
  "alpaka-bravo-brief-14": [66, 797],
  "alpaka-bravo-brief-16": [27, 557],
  "alpaka-bravo-sling-max-v2": [20, 773],
  "alpaka-bravo-tote-v2-12l": [63, 696],
  "alpaka-bravo-tote-v2-14l": [64, 659],
  "alpaka-flow-satchel-10l": [87, 1128],
  "alpaka-flow-satchel-2l": [61, 394],
  "alpaka-flow-satchel-4l": [97, 477],
  "aer-cable-kit-3": [86, 913],
  "aer-gym-tote-2": [27, 703],
  "aer-pro-brief": [42, 825],
  "aer-simple-pouch": [33, 381],
  "aer-tech-brief": [38, 948],
  "aer-tech-sling-3": [40, 839],
  "gossamer-gear-piku-sling": [10, 447],
  "tomtoc-explorer-t21-10l": [207, 1284],
  "tomtoc-wander-t26-5-5l": [64, 527],
  "waterfield-shinjuku-sling": [30, 724],
  "waterfield-traverse-sling": [167, 836],
  "boundary-supply-rift-sling-4-5l": [21, 1003],
  "rework-toshi-sling-2-5l-v2": [82, 1261],
  "rework-toshi-sling-5l-v2": [30, 1381],
  "able-carry-core-sling-mini": [36, 876],
  "ctactical-ct5-neo-sling": [112, 1178],
  "evergoods-civic-access-sling-1l": [104, 1329],
  "orbitkey-urban-sling-mini-2l": [116, 919],
  "dsptch-slingpack-small": [40, 588],
  "tom-bihn-aeronaut-30": [70, 1782],
  "tom-bihn-pilot": [35, 1320],
  "tom-bihn-side-effect": [160, 1805],
  "tom-bihn-side-hustle": [165, 1480],
  "pioneer-carry-safari-sling": [406, 2278],
  "pioneer-carry-commuter-zip-wallet": [163.5, 4371],
  "pioneer-carry-global-pouch": [17.3, 3204.4],
  "pioneer-carry-global-pouch-raide": [284.7, 3641.5],
  "bellroy-lite-sling-7l": [966, 4335],
  "bellroy-lite-sling-mini-4l": [1194, 4206],
  "evergoods-transit-duffel-35l": [152.1, 3717.3],
  "evergoods-transit-duffel-25l": [202.8, 4232.8],
  "able-carry-core-sling": [105.6, 4128.6],
  "evergoods-civic-daily-tote-24l": [107.8, 2169.4],
  "peak-design-outdoor-sling-7l": [215, 4145],
  "peak-design-outdoor-sling-4l": [125, 4055],
  "peak-design-outdoor-sling-2l": [235, 3955],
  "tomtoc-light-t12-accessory-pouch-1l": [630, 4230],
  "tomtoc-light-t12-accessory-pouch-1-8l": [498, 4218],
  "tomtoc-terra-a27-portable-pouch": [354, 4182],
  "bagsmart-blast-4-5l-hanging-toiletry-bag": [198, 4098],
  "nomatic-system-hybrid-sling-3l": [190, 3990],
  "pioneer-carry-global-pouch-xl": [144, 4614],
};

/** Throws unless the body's edges stand either side of its recorded middle, evenly to within 1 % of its width. */
export function checkBodyEdges(edges: BodyEdges | undefined, centre: BodyCentre | null | undefined): void {
  if (!edges) throw new Error("a bag wider than tall needs its body's left and right edges in BODY_EDGES");
  const [left, right] = edges;
  const middle = (left + right) / 2;
  if (!(right > left && centre && Math.abs(middle - centre[0]) <= (right - left) / 100))
    throw new Error(
      `the middle of its BODY_EDGES, ${middle}, is not its body centre, ${centre?.[0]}: measure both again`,
    );
}

/**
 * The longest published side each drawing class takes, in mm (ADR-0061). A list draws every bag of a class at one scale,
 * its limit `CLASS_LIMIT_PX` long.
 */
export const DRAWING_CLASSES = [300, 400, 600, 800] as const;
export type DrawingClass = (typeof DRAWING_CLASSES)[number];
/** 10 cm is then 64, 48, 32 or 24 px, so a grid square is always whole pixels. */
export const CLASS_LIMIT_PX = 192;

/** The class of a bag whose longest published side is `mm`. A side of exactly 40 cm is in the class above. */
export function sizeClass(mm: number): DrawingClass {
  const limit = DRAWING_CLASSES.find((most) => (most === 400 ? mm < most : mm <= most));
  if (!limit) throw new Error(`its longest side, ${mm} mm, is over the largest drawing class, 800 mm`);
  return limit;
}

/**
 * The sizes of one product that would fall in different classes, by slug, and the one class they share: the largest
 * size's, unless the owner set another (`reason`). Every other product's sizes land in one class anyway.
 */
export const DRAWING_FAMILIES: readonly {
  readonly limit: DrawingClass;
  readonly bags: readonly string[];
  readonly reason?: string;
}[] = [
  {
    limit: 400,
    bags: [
      // One a line: side by side, the secret scan takes these two names for a key and its value.
      "orbitkey-daily-tote-16l",
      "orbitkey-daily-tote-21l",
    ],
    reason: "Owner, 26 Dec 2026: the 21L is 1 cm over the limit, and that alone would shrink both.",
  },
  {
    limit: 400,
    bags: ["bellroy-venture-sling-6l", "bellroy-venture-sling-9l", "bellroy-venture-sling-10l"],
  },
  { limit: 400, bags: ["aer-day-sling-4", "aer-day-sling-4-max"] },
  {
    limit: 800,
    bags: [
      "peak-design-travel-duffel-35l",
      "peak-design-travel-duffel-50l",
      "peak-design-travel-duffel-65l",
      "peak-design-travel-duffel-80l",
    ],
  },
  { limit: 800, bags: ["bellroy-venture-ready-duffel-40l", "bellroy-venture-ready-duffel-55l"] },
  { limit: 600, bags: ["cotopaxi-allpa-30l-gear-hauler-tote", "cotopaxi-allpa-60l-gear-hauler-tote"] },
  {
    limit: 600,
    bags: ["peak-design-everyday-sling-3l", "peak-design-everyday-sling-6l", "peak-design-everyday-sling-10l"],
  },
  { limit: 600, bags: ["bellroy-classic-messenger-6l", "bellroy-classic-messenger-13l"] },
  {
    limit: 800,
    bags: [
      "patagonia-black-hole-duffel-40l",
      "patagonia-black-hole-duffel-55l",
      "patagonia-black-hole-duffel-70l",
      "patagonia-black-hole-duffel-100l",
    ],
  },
  { limit: 800, bags: ["osprey-farpoint-40", "osprey-farpoint-55", "osprey-farpoint-70"] },
  { limit: 800, bags: ["osprey-fairview-40", "osprey-fairview-70"] },
  { limit: 800, bags: ["osprey-sojourn-porter-30l", "osprey-sojourn-porter-46l", "osprey-sojourn-porter-65l"] },
  { limit: 600, bags: ["alpaka-bravo-brief-14", "alpaka-bravo-brief-16"] },
  { limit: 600, bags: ["alpaka-flow-satchel-2l", "alpaka-flow-satchel-4l", "alpaka-flow-satchel-10l"] },
  { limit: 600, bags: ["tomtoc-explorer-t21-10l", "tomtoc-explorer-t21-s"] },
  { limit: 400, bags: ["able-carry-core-sling-mini", "able-carry-core-sling", "able-carry-core-sling-plus"] },
  { limit: 400, bags: ["evergoods-civic-access-sling-1l", "evergoods-civic-access-sling-2l"] },
  {
    limit: 400,
    bags: ["peak-design-outdoor-sling-2l", "peak-design-outdoor-sling-4l", "peak-design-outdoor-sling-7l"],
  },
];

/**
 * The bags drawn at another height than the published one, by slug, with that height in mm. It sets the bag's class, its
 * scale and its height line; the specs keep the published figure.
 */
export const DRAWN_HEIGHTS: Readonly<Record<string, number>> = {
  // Owner, 27 Dec 2026: drawn rolled, about 475 mm, measured from the maker's photos by the published 280 mm width.
  // The published 640 mm would draw it a third too wide.
  "heimplanet-carry-essentials-commuter-pack-18l": 475,
};

/** The one class every version of a bag is drawn in, or none when it publishes no size. */
export function drawingClass(
  slug: string,
  sizes: readonly ({ height: number; width: number } | null)[],
): DrawingClass | undefined {
  const sides = sizes.flatMap((size) => (size ? [DRAWN_HEIGHTS[slug] ?? size.height, size.width] : []));
  if (!sides.length) return undefined;
  const own = sizeClass(Math.max(...sides));
  return DRAWING_FAMILIES.find(({ bags }) => bags.includes(slug))?.limit ?? own;
}

/**
 * A ¾ is drawn with its longest inked side as long as the front's. These keep the size the owner approved on 23 and 24
 * Dec 2026 instead, given as a share of the front's (ADR-0061).
 */
export const ISO_SHARES: Readonly<Record<string, number>> = {
  "alpaka-pivot-duffel-28l": 1.191,
  "bellroy-venture-ready-duffel-40l": 0.887,
  "bellroy-venture-ready-sling-2-5l": 0.754,
  "bellroy-venture-ready-sling-4l": 0.819,
  "bellroy-venture-sling-10l": 0.757,
  "peak-design-travel-duffel-35l": 0.891,
  "peak-design-travel-duffel-50l": 1.166,
  "thule-aion-duffel-35l": 0.821,
};

/**
 * The bags whose straps or handles stand differently in the front and the ¾, by drawing folder, with the length of the
 * body along its own long side in the ¾: in the drawing's units, straps and handles left out, read by a person and
 * checked by another model. That body is drawn as long as the front's body (ADR-0061).
 */
export const ISO_BODY_LENGTHS: Readonly<Record<string, number>> = {
  "tomtoc-aviator-t35-1-5l": 1845,
  "tomtoc-aviator-t35-2-5l": 2030,
  "tomtoc-aviator-t35-3-5l": 2013,
  "bellroy-classic-sling-3l": 837,
  "bellroy-classic-sling-5l": 897,
  "bellroy-classic-sling-7l": 1017,
  "bellroy-tokyo-side-bag-1l": 3205,
  "bellroy-tokyo-work-bag-20l": 2757,
  "black-ember-tkx": 683,
  "bellroy-lite-sling-7l": 5250,
  "bellroy-lite-sling-mini-4l": 4140,
  "peak-design-outdoor-sling-2l": 1868,
  "peak-design-outdoor-sling-4l": 2740,
  "peak-design-outdoor-sling-7l": 3060,
};

/**
 * How long each state of a bag is drawn, in mm, by drawing folder: the front's body height, or a ¾'s longest inked side
 * where that is its only view. A state has no published size of its own in the catalogue, so its page prints none.
 */
export const STATE_LENGTHS: Readonly<Record<string, number>> = {
  // Piorama publishes no length at 46 L. Measured by the width of the front pocket, which is the same at every size: 582 mm
  // against the published 406 mm at 31 L, and 653 mm against the published 813 mm at 62 L. This is halfway.
  "piorama-adjustable-bag-a10-46l": 617,
  // Published.
  "piorama-adjustable-bag-a10-62l": 813,
  // Measured against the published 311 mm width; Piorama publishes no size for the bag worn on the back.
  "piorama-adjustable-bag-a10-backpack": 575,
};

/**
 * Checks the `view`'s own body box, where it has one, against its drawing's `viewBox`: measured on that very viewBox, all
 * four numbers (else the drawing has changed: remeasure the box), top above bottom, within the viewBox. Throws on a box
 * for a ¾ view.
 */
export function checkBodyBox(boxes: Partial<Record<View, BodyBox>> | undefined, view: View, viewBox: ViewBox): void {
  const box = boxes?.[view];
  if (!box) return;
  if (view === "iso") throw new Error("the ¾ view is drawn in perspective and is never measured; remove its body box");
  const [top, bottom, measuredOn, angle] = box;
  if (measuredOn.length !== 4 || measuredOn.some((n, i) => n !== viewBox[i])) {
    throw new Error(
      `the ${view} view's body box was measured on the viewBox ${measuredOn.join(" ")}, not ${viewBox.join(" ")}: ` +
        "remeasure this body box",
    );
  }
  const height = viewBox[3];
  if (!(top >= 0 && top < bottom && bottom <= height)) {
    throw new Error(`the ${view} view's body box [${top}, ${bottom}] must lie within 0-${height}, top first`);
  }
  if (angle !== undefined && !(Math.abs(angle) > 0 && Math.abs(angle) < 90)) {
    throw new Error(
      `the ${view} view's body box is at ${angle} degrees, not between -90 and 90; a level bag has no angle`,
    );
  }
}

/** A view's `tilt`, from its checked box and body middle; undefined for a level bag or one with no published size. */
export function bodyTilt(
  box: BodyBox | undefined,
  centre: BodyCentre | null | undefined,
  sizes: readonly ({ height: number; width: number } | null)[],
): Tilt | undefined {
  const measured = sizes.filter((size) => size !== null);
  if (box?.[3] === undefined || !centre || !measured.length) return undefined;
  const [, bottom, [, , width, height], angle] = box;
  return {
    angle,
    base: bottom / height - 0.5,
    middle: (centre[0] - width / 2) / height,
    span: Math.max(...measured.map((size) => size.width)) / Math.min(...measured.map((size) => size.height)),
  };
}

/**
 * `limit` is the bag's class (`drawingClass`), the same for all its sets. Absent for a bag that publishes no size.
 * `drawnMm` is its row in `DRAWN_HEIGHTS`, and `lengthMm` a state's in `STATE_LENGTHS`.
 */
interface SetSize {
  limit?: DrawingClass;
  drawnMm?: number;
  lengthMm?: number;
  packed?: Drawing;
  open?: (Drawing & { label: string })[];
}
export type DrawingSet = SetSize & { front: Drawing } & (
    | { side: Drawing; back?: Drawing; iso?: Drawing }
    | { side?: never; back?: Drawing; iso: Drawing }
    | { side?: never; back?: never; iso?: never }
  );
/** A set a bag's own page draws. That of a state may be a ¾ alone, which no list or card takes. */
export type PageSet = DrawingSet | (SetSize & { front?: never; side?: never; back?: never; iso: Drawing });

/**
 * Larger text widens the labels but not the drawings, so the room under a view, and on a phone's row between two, grows
 * faster than the text.
 */
const TILTED_CSS =
  ".tilted{position:relative;display:flex;align-items:flex-start;margin-bottom:max(.4rem,2rem - 26px)}" +
  ".tilted svg{flex:none;zoom:var(--z,1)}" +
  ".tilt-line{position:absolute;inset:0 auto auto 0;display:flex;align-items:flex-end;pointer-events:none}" +
  ".tilt-line>span{width:0;height:0;rotate:calc((var(--ga,0)*10 + var(--gb,0) + var(--gc,0)/10 + var(--gd,0)/100)*var(--gm,1)*1deg)}" +
  ".tilt-line .dw{margin:0}" +
  "@media screen and (max-width:899px){.drawing-strip .vw.vw:has(.tilted){--left:max(.3125rem,1rem - 11px);--right:var(--left)}}";

/** The digits a tilted line's turn is written in (`shiftClass`). */
const DIGIT_CSS = [..."abcd"]
  .flatMap((place) => Array.from({ length: 9 }, (_, i) => `.g${place}${i + 1}{--g${place}:${i + 1}}`))
  .concat(".gm{--gm:-1}")
  .join("");

/** The rules for a tilted bag's lines, for a sheet whose page draws one of these sets; "" for every other. */
export function tiltedCss(sets: readonly (PageSet | undefined)[]): string {
  return sets.some((set) => set?.front?.tilt || set?.back?.tilt) ? TILTED_CSS + DIGIT_CSS : "";
}

/**
 * Digit classes (`ga` tens, `gb` ones, `gc` tenths, `gd` hundredths, `gm` minus) for a number under 100, as
 * `TILTED_CSS` reads them. Zero digits emit no class; non-finite values or 100% and above stop the build.
 */
export function shiftClass(percent: number): string | undefined {
  if (!Number.isFinite(percent)) {
    throw new Error(`shift ${percent}% is outside the digit classes (under 100%)`);
  }
  const hundredths = Math.round(Math.abs(percent) * 100);
  if (hundredths >= 10_000) {
    throw new Error(`shift ${percent}% is outside the digit classes (under 100%)`);
  }
  if (!hundredths) return undefined;
  const digits = [
    Math.floor(hundredths / 1000),
    Math.floor(hundredths / 100) % 10,
    Math.floor(hundredths / 10) % 10,
    hundredths % 10,
  ];
  const out = digits.flatMap((d, i) => (d ? [`g${"abcd"[i]}${d}`] : []));
  if (percent < 0) out.push("gm");
  return out.join(" ");
}
