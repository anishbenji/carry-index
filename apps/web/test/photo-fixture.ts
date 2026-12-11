import type { PublicModel } from "@cj/schema";

export const PHOTO: NonNullable<PublicModel["photos"]>[number] = {
  paths: {
    avif: "/photos/example-maker/sample-ba7816bf-640.avif",
    webp: "/photos/example-maker/sample-ba7816bf-640.webp",
    avif_large: "/photos/example-maker/sample-ba7816bf-1000.avif",
    webp_large: "/photos/example-maker/sample-ba7816bf-1000.webp",
  },
  widths: [640, 1000],
  sha256: { avif: "a".repeat(64), webp: "a".repeat(64), avif_large: "a".repeat(64), webp_large: "a".repeat(64) },
  trim: { left: 100, right: 200 },
  alt: "Example pack, front pocket open",
  caption: "Front pocket open",
  viewer_caption: "Light, Heavy · Front pocket open",
  tile_label: "Light, Heavy · 36L shown",
  versions: [
    { slug: "example-pack-30l-light", name: "Light" },
    { slug: "example-pack-30l-heavy", name: "Heavy" },
  ],
  credit_text: "Example Review, edited",
  credit_url: "https://example.org/review",
};
