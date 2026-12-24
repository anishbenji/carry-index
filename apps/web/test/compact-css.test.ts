import { expect, it } from "vitest";
import { compactCss } from "../build/compact-css.ts";

it("drops comments and spare spaces, and leaves strings and the spaces a selector or value needs", () => {
  const css = `/* The bag's "own" rules; { not } these. */
#plot .key:is(.a, .b) > i,
#plot
  p {
  font:
    1rem / 1.5 serif;
  /* Two; notes */
  content: "/* a  ; b */ ";
}

@media (max-width: 22em) {
  #plot {
    width: calc(1em + 2px);
  }
}
`;
  expect(compactCss(css)).toBe(
    '#plot .key:is(.a, .b) > i, #plot p{font: 1rem / 1.5 serif;content: "/* a  ; b */ ";}' +
      "@media (max-width: 22em){#plot{width: calc(1em + 2px);}}",
  );
});
