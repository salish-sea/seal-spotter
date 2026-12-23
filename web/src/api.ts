import type { Answer, Decision, Sample, Seal, Sighting, Upload } from "./types.ts";

export interface Session {
  email: string | null;
  googleClientId: string;
}

export interface Api {
  /** In a preview nothing is sent or saved, and only the samples have suggestions. */
  preview: boolean;
  catalog(): Promise<{ seals: Seal[]; samples: Sample[] }>;
  upload(upload: Upload): Promise<Sighting>;
  propose(sighting: Sighting, answer: Answer): Promise<void>;
  session(): Promise<Session>;
  signIn(credential: string, nonce: string): Promise<void>;
  signOut(): Promise<void>;
  queue(): Promise<Sighting[]>;
  decide(sighting: Sighting, decision: Decision): Promise<void>;
}

class ServiceApi implements Api {
  preview = false;
  private tokens = new Map<string, string>();

  constructor(private base: string) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, { credentials: "include", ...init });
    } catch {
      throw new Error("Seal Spotter could not be reached. Check your connection and try again.");
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const detail = typeof body?.detail === "string" ? body.detail : null;
      throw new Error(detail ?? "Something went wrong on our side. Please try again.");
    }
    return response.json();
  }

  private post<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
    return this.call(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  }

  private absolute<T extends { url: string }>(photo: T): T {
    return { ...photo, url: new URL(photo.url, this.base || location.href).href };
  }

  private sighting = (s: Sighting): Sighting => ({ ...s, photo: this.absolute(s.photo) });

  async catalog() {
    const { seals } = await this.call<{ seals: Seal[] }>("/api/catalog");
    return {
      seals: seals.map((s) => ({ ...s, photos: s.photos.map((p) => this.absolute(p)) })),
      samples: [],
    };
  }

  async upload(upload: Upload) {
    const form = new FormData();
    const { box } = upload;
    form.set("photo", upload.file, "photo");
    form.set("box", JSON.stringify([box.left, box.top, box.right, box.bottom]));
    form.set("agreed", "true");
    for (const key of ["side", "date", "place", "source", "contributor", "comment"] as const) {
      form.set(key, upload[key]);
    }
    const reply = await this.call<{ token: string; sighting: Sighting }>("/api/sightings", {
      method: "POST",
      body: form,
    });
    this.tokens.set(reply.sighting.id, reply.token);
    return this.sighting(reply.sighting);
  }

  async propose(sighting: Sighting, answer: Answer) {
    await this.post(
      `/api/sightings/${sighting.id}/proposal`,
      { answer: answer.answer, seal_id: answer.answer === "match" ? answer.sealId : null },
      { "x-sighting-token": this.tokens.get(sighting.id) ?? "" },
    );
  }

  session = () => this.call<Session>("/api/session");

  async signIn(credential: string, nonce: string) {
    await this.post("/api/session", { credential, nonce });
  }

  async signOut() {
    await this.post("/api/session/end", {});
  }

  async queue() {
    const { sightings } = await this.call<{ sightings: Sighting[] }>("/api/review");
    return sightings.map(this.sighting);
  }

  async decide(sighting: Sighting, { sealId, ...decision }: Decision) {
    await this.post(`/api/review/${sighting.id}`, { ...decision, seal_id: sealId });
  }
}

/** Everything in the browser, from a catalog exported by tools/export_preview.py. */
class PreviewApi implements Api {
  preview = true;
  private data?: Promise<{ seals: Seal[]; samples: Sample[] }>;
  private pending: Sighting[] = [];

  constructor(private url: string) {}

  catalog() {
    this.data ??= this.load().catch((error) => {
      this.data = undefined; // so that trying again can work
      throw error;
    });
    return this.data;
  }

  private async load() {
    const base = new URL(this.url, location.href);
    const response = await fetch(base).catch(() => null);
    if (!response?.ok) throw new Error("The seal catalog could not be loaded.");
    const { seals, samples } = (await response.json()) as { seals: Seal[]; samples: Sample[] };
    const place = <T extends { url: string }>(photo: T) => ({ ...photo, url: new URL(photo.url, base).href });
    const ready = {
      seals: seals.map((s) => ({ ...s, photos: s.photos.map(place) })),
      samples: samples.map((s) => ({ ...s, photo: place(s.photo) })),
    };
    // Something for a reviewer to look at.
    this.pending = ready.samples.slice(-2).map((s, i) => ({
      ...fromSample(s),
      contributor: ["Example visitor", "Example camera trap"][i]!,
      source: i ? "camera-trap" : "person",
      proposal: i ? null : "match",
      proposedSealId: i ? null : s.suggestions[0]!.sealId,
    }));
    return ready;
  }

  async upload(upload: Upload): Promise<Sighting> {
    const { url, width, height } = await cut(upload);
    return {
      id: crypto.randomUUID(),
      photo: { id: "mine", url, side: upload.side, width, height, credit: upload.contributor, license: "" },
      date: upload.date || null,
      place: upload.place,
      source: upload.source,
      contributor: upload.contributor,
      comment: upload.comment,
      proposal: null,
      proposedSealId: null,
      suggestions: [],
    };
  }

  async propose(sighting: Sighting, answer: Answer) {
    sighting.proposal = answer.answer;
    sighting.proposedSealId = answer.answer === "match" ? answer.sealId : null;
    this.pending = [sighting, ...this.pending.filter((s) => s.id !== sighting.id)];
  }

  async session() {
    return { email: "a reviewer", googleClientId: "" };
  }

  async signIn() {}
  async signOut() {}

  async queue() {
    await this.catalog();
    return this.pending;
  }

  async decide(sighting: Sighting, decision: Decision) {
    this.pending = this.pending.filter((s) => s.id !== sighting.id);
    if (decision.decision !== "match" && decision.decision !== "new") return;
    const { seals } = await this.catalog();
    let seal = seals.find((s) => s.id === decision.sealId);
    if (!seal) {
      seal = {
        id: `HS-${crypto.randomUUID().slice(0, 5).toUpperCase()}`,
        registerId: null,
        catalog: "shilshole",
        code: null,
        name: decision.name ?? "",
        pelage: decision.pelage ?? null,
        marks: decision.marks ?? "",
        photos: [],
        encounters: [],
      };
      seals.push(seal);
    }
    seal.photos.push({ ...sighting.photo, id: crypto.randomUUID() });
    seal.encounters.push({ date: sighting.date, place: sighting.place, note: "" });
  }
}

export const fromSample = (sample: Sample): Sighting => ({
  id: sample.id,
  photo: sample.photo,
  date: sample.date,
  place: sample.place,
  source: "person",
  contributor: "",
  comment: "",
  proposal: null,
  proposedSealId: null,
  suggestions: sample.suggestions,
});

/** The box out of the photo, as an image of its own. */
async function cut({ file, box }: Upload): Promise<{ url: string; width: number; height: number }> {
  const image = await createImageBitmap(file);
  const width = Math.round((box.right - box.left) * image.width);
  const height = Math.round((box.bottom - box.top) * image.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(image, -box.left * image.width, -box.top * image.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  if (!blob) throw new Error("That photo could not be cropped.");
  return { url: URL.createObjectURL(blob), width, height };
}

const service: string | undefined = import.meta.env.VITE_API_URL;
export const api: Api =
  service !== undefined
    ? new ServiceApi(service.replace(/\/$/, ""))
    : new PreviewApi(import.meta.env.VITE_CATALOG_URL ?? "./catalog/catalog.json");
