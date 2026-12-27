/**
 * Which of the `count` files of bag sizes holds a bag: a hash of its whole slug, which spreads names of one length or
 * one maker evenly. The build, the page and the gate all ask here, so they cannot disagree. It sits here because the
 * gate cannot depend on the web app.
 */
export function sizesFile(slug: string, count: number): number {
  let hash = 0;
  for (const letter of slug) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return hash % count;
}
