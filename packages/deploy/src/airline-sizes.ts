/**
 * Which of the `count` files of bag sizes holds a bag: the sum of its slug's letters, which spreads names of one length
 * or one maker, in the fewest bytes a page can carry. The build, the page and the gate all ask here, so they cannot
 * disagree. It sits here because the gate cannot depend on the web app.
 */
export const sizesFile = (slug: string, count: number): number =>
  [...slug].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % count;
