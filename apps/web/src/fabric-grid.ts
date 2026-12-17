/**
 * The fabric grid's classes for a listing with `count` fabric cards (styled in listing.css). The build sets the column
 * count and which cards end the grid, rather than CSS inferring them from the cards present, so a card painted while
 * the rest of the HTML is still arriving never moves when the next one lands.
 *
 * From 1100 px up to four cards share one row; five or more go three a row. Two a row from 520 px. A card alone on the
 * last row takes the row, and two cards on a last row of three share it.
 */
export function fabricGrid(count: number): { grid: string; card: (index: number) => string } {
  const columns = count > 4 ? 3 : count;
  return {
    grid: columns >= 3 ? `fabric-grid fab-c${columns}` : "fabric-grid",
    card: (index) => {
      const fromEnd = count - index;
      return [
        "fab-card",
        count % 2 === 1 && fromEnd === 1 && "fab-alone2",
        columns === 3 && count % 3 === 1 && fromEnd === 1 && "fab-alone3",
        columns === 3 && count % 3 === 2 && fromEnd <= 2 && "fab-pair3",
      ]
        .filter(Boolean)
        .join(" ");
    },
  };
}
