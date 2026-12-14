import { z } from "zod";

const line = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^\S(?:[^\p{C}]*\S)?$/u);

/** A journal post: `content/journal/<slug>.md`, its front matter and its text. Strict, so no other field is dropped unseen. */
export const journalPostSchema = z.strictObject({
  slug: z
    .string()
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: line(100),
  /** The day shown on the post, which also orders the list. */
  date: z.iso.date(),
  /** For search results and shared links; no page shows it. */
  description: line(200),
  /** The text, in the fabric notes' Markdown. */
  body: z.string().regex(/\S/),
});

export type JournalPost = z.infer<typeof journalPostSchema>;
