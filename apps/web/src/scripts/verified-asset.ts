export interface VerifiedAsset {
  url: string;
  integrity: string;
}

export function add<K extends keyof HTMLElementTagNameMap>(p: HTMLElement, t: K, s?: string, c?: string) {
  const e = p.ownerDocument.createElement(t);
  if (s) e.textContent = s;
  if (c) e.className = c;
  p.append(e);
  return e;
}

export function digestAsset(prefix: string, suffix: string, digest: string, hex?: boolean): VerifiedAsset {
  const id = hex
    ? [...atob(digest)].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("")
    : digest.slice(0, 8).replaceAll("+", "-").replaceAll("/", "_");
  return { url: `/assets/${prefix}-${id}.${suffix}`, integrity: `sha256-${digest}` };
}

export async function verifiedText(
  { url, integrity }: VerifiedAsset,
  signal?: AbortSignal,
  cache: RequestCache = "default",
): Promise<string> {
  const response = await fetch(url, { cache, integrity, mode: "same-origin", signal: signal ?? null });
  if (!response.ok) throw new Error(url);
  return response.text();
}

export function adoptStyle(doc: Document, css: string): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  doc.adoptedStyleSheets.push(sheet);
}
