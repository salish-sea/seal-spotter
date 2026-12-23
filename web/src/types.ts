export type Side = "left" | "right" | "front" | "other";
export type Pelage = "dark" | "brown" | "mixed" | "light";

export interface Photo {
  id: string;
  url: string;
  side: Side;
  width: number;
  height: number;
  credit: string;
  license: string;
}

export interface Encounter {
  date: string | null;
  place: string;
  note: string;
}

export interface Seal {
  id: string; // HS-7K3QF, permanent
  registerId: string | null; // SSA:nnnnnnn, once github.com/salish-sea/animals lists it
  catalog: string;
  code: string | null;
  name: string;
  pelage: Pelage | null;
  marks: string;
  photos: Photo[];
  encounters: Encounter[];
}

export interface Suggestion {
  sealId: string;
  photoId: string;
  probability: number | null;
}

export type Answer = { answer: "match"; sealId: string } | { answer: "new" } | { answer: "unsure" };

export interface Sighting {
  id: string;
  photo: Photo;
  date: string | null;
  place: string;
  source: "person" | "camera-trap";
  contributor: string;
  comment: string;
  proposal: "match" | "new" | "unsure" | null;
  proposedSealId: string | null;
  suggestions: Suggestion[];
}

/** Fractions of the photo's width and height. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Upload {
  file: Blob;
  box: Box;
  side: Side;
  date: string;
  place: string;
  source: "person" | "camera-trap";
  contributor: string;
  comment: string;
}

export interface Decision {
  decision: "match" | "new" | "unresolved" | "reject";
  sealId?: string;
  name?: string;
  pelage?: Pelage | null;
  marks?: string;
  note?: string;
}

/** A photo to try in the preview, with suggestions worked out beforehand. */
export interface Sample {
  id: string;
  photo: Photo;
  date: string | null;
  place: string;
  suggestions: Suggestion[];
}

export const SIDES: { value: Side; label: string }[] = [
  { value: "left", label: "Left side" },
  { value: "front", label: "Front" },
  { value: "right", label: "Right side" },
  { value: "other", label: "Another view" },
];

export const PELAGES: { value: Pelage; label: string }[] = [
  { value: "dark", label: "Dark, light marks" },
  { value: "brown", label: "Brown, light marks" },
  { value: "mixed", label: "Mixed" },
  { value: "light", label: "Light, dark marks" },
];

export const PLACES = [
  "Ballard Locks",
  "Shilshole Bay",
  "Shilshole jetty",
  "Golden Gardens shallows",
];
