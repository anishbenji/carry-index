import { z } from "zod";

// Cross-record checks run on input. The public catalogue schema must stay callback-free for the deploy gate.
export function claimVersionsSchema(versions: string[]) {
  return z
    .array(z.enum(versions))
    .min(1)
    .max(versions.length - 1)
    .refine((ids) => new Set(ids).size === ids.length);
}
