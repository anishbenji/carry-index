/**
 * A stylesheet without its comments and spare spaces, for one the build reads from disk: Vite minifies only the sheets
 * it is given as inputs, so this one would reach readers as it is written. Double-quoted strings stay as they are.
 */
export function compactCss(css: string): string {
  return css
    .replace(/("[^"]*")|\/\*[\s\S]*?\*\//g, (_, string?: string) => string ?? " ")
    .replace(/("[^"]*")|\s*([{};])\s*|\s+/g, (_, string?: string, mark?: string) => string ?? mark ?? " ")
    .trim();
}
