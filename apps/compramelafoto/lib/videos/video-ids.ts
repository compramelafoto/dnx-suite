/** Ids de video que manda el checkout (`videoIds`), enteros positivos. Cualquier otra cosa se descarta. */
export function parseVideoIdsFromBody(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((n: unknown) => parseInt(String(n), 10)).filter((n: number) => Number.isFinite(n) && n > 0);
}
