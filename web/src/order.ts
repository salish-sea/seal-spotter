import type { Pelage, Photo, Seal, Side, Suggestion } from "./types.ts";

export interface Candidate {
  seal: Seal;
  photos: Photo[]; // the most comparable first
  suggestion: Suggestion | null;
}

/** Suggested seals first, as ranked; then everyone else, in catalog order. Nobody is left out. */
export function candidates(
  seals: Seal[],
  suggestions: Suggestion[],
  side: Side,
  pelage: Pelage | null,
): Candidate[] {
  const rank = new Map(suggestions.map((s, i) => [s.sealId, i]));
  return seals
    .filter((seal) => seal.photos.length > 0 && (!pelage || seal.pelage === pelage))
    .map((seal, i) => ({ seal, at: rank.get(seal.id) ?? suggestions.length + i }))
    .sort((a, b) => a.at - b.at)
    .map(({ seal }) => {
      const suggestion = suggestions[rank.get(seal.id) ?? -1] ?? null;
      return { seal, suggestion, photos: comparable(seal.photos, side, suggestion?.photoId) };
    });
}

/** The photo the matcher found most alike, then photos of the same side, then the rest. */
export function comparable(photos: Photo[], side: Side, first?: string): Photo[] {
  const weight = (p: Photo) => (p.id === first ? 0 : p.side === side ? 1 : 2);
  return [...photos].sort((a, b) => weight(a) - weight(b));
}

/** In words, because a percentage reads as more certain than this is. */
export function strength(suggestion: Suggestion | null): string {
  const p = suggestion?.probability;
  if (p == null) return suggestion ? "Suggested" : "";
  if (p >= 0.6) return "Looks alike";
  if (p >= 0.25) return "Possible";
  return "Weak";
}

export const sealTitle = (seal: Seal) => (seal.code ? `${seal.name} ${seal.code}` : seal.name);

export function niceDate(date: string | null): string {
  if (!date) return "Date unknown";
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year!, month! - 1, day).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
