/**
 * Where the skip link (`#main`) lands: focusable but not a Tab stop. On <main> itself, tabindex would let a click on
 * any text inside take focus and send the next Tab back to the top. The layout puts it at the start of <main>; a page
 * that opens with its own repeated navigation (a fabric note's sheet menu) puts it after that menu instead, so the
 * skip link bypasses that block too (WCAG 2.4.1).
 */
export function SkipTarget() {
  return <div id="main" class="skip-target" tabindex="-1" />;
}
