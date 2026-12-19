export async function verifiedText(
  { url, integrity }: { url: string; integrity: string },
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(url, { integrity, mode: "same-origin", signal: signal ?? null });
  if (!response.ok) throw new Error(url);
  return response.text();
}

export function adoptStyle(doc: Document, css: string): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  doc.adoptedStyleSheets.push(sheet);
}
