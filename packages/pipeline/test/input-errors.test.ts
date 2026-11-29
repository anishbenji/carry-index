import { describe, expect, it } from "vitest";
import { z } from "zod";
import { idSchema, zodProblems } from "../src/input-errors.ts";

/** The problems `schema` reports for `value`, as `zodProblems` prints them. */
const problems = (schema: z.ZodType, value: unknown): string => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error("expected a failure");
  return zodProblems(result.error, schema);
};

describe("zodProblems prints only the schema's own field names and list indices (35 r14, P1)", () => {
  const entry = z.object({ kind: z.string(), tags: z.array(z.string()).optional() });

  it("shows a record key by its length, whatever the issue and however plain the key", () => {
    const keyed = z.record(idSchema, entry);
    expect(problems(keyed, { "order-ref-99123": { kind: 1 } })).toBe("(a key of 15 characters).kind: invalid_type");
    expect(problems(keyed, { kind: { kind: "x", tags: ["a", 2] } })).toBe(
      "(a key of 4 characters).tags.1: invalid_type",
    );
    expect(problems(keyed, { BAD_KEY: { kind: "x" } })).toBe("(a key of 7 characters): invalid_key");
  });

  it("sees through optional, nullable, default, pipe and union to the fields and records inside", () => {
    // A plain union reports `invalid_union` at its own place; a discriminated one reports inside the chosen option.
    const wrapped = z.object({
      outer: z
        .discriminatedUnion("t", [
          z.object({ t: z.literal("a"), inner: z.record(z.string(), entry).nullable().default(null) }),
          z.object({ t: z.literal("b") }),
        ])
        .optional()
        .pipe(z.any()),
    });
    expect(problems(wrapped, { outer: { t: "a", inner: { "private-name": { kind: 7 } } } })).toBe(
      "outer.inner.(a key of 12 characters).kind: invalid_type",
    );
  });

  it("shows records nested in lists and records, every key by its length", () => {
    const nested = z.array(z.object({ byName: z.record(z.string(), z.record(z.string(), z.number())) }));
    expect(problems(nested, [{ byName: {} }, { byName: { "first-key": { second: "x" } } }])).toBe(
      "1.byName.(a key of 9 characters).(a key of 6 characters): invalid_type",
    );
  });

  it("shows a field name the schema does not define by its length, even under a known object", () => {
    const checked = z
      .object({ a: z.string() })
      .superRefine((_value, ctx) => ctx.addIssue({ code: "custom", path: ["a", "not-a-field"], message: "x" }));
    expect(problems(checked, { a: "x" })).toBe("a.(a key of 11 characters): custom");
  });

  it("shows a number by its length where the schema has no list", () => {
    const checked = z
      .object({ a: z.string() })
      .superRefine((_value, ctx) => ctx.addIssue({ code: "custom", path: [12345], message: "x" }));
    expect(problems(checked, { a: "x" })).toBe("(a key of 5 characters): custom");
  });

  it("finds a record inside a set, whose members Zod reports without an index", () => {
    // A field named like the key, after the set: the key must still not be read as that field. The cast only lets the
    // pipe's output type differ from its input's; the walk is what is under test.
    const fields = z.object({ orderRef: z.string() }) as unknown as z.ZodType<unknown, Set<Record<string, string>>>;
    const members = z.set(z.record(z.string(), z.string())).pipe(fields);
    expect(problems(members, new Set([{ orderRef: 1 }]))).toBe("(a key of 8 characters): invalid_type");
  });

  it("reads a lazy schema as Zod parsed it, not by calling its getter again", () => {
    let calls = 0;
    const lazy = z.lazy(() => (calls++ === 0 ? z.record(z.string(), z.number()) : z.object({ orderRef: z.number() })));
    expect(problems(lazy, { orderRef: "x" })).toBe("(a key of 8 characters): invalid_type");
  });

  it("prints the top level as (top)", () => {
    expect(problems(z.string(), 1)).toBe("(top): invalid_type");
  });
});
