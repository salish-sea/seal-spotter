import { expect, test } from "vitest";
import { between, bigEnough, drag, START } from "./box.ts";
import { candidates, strength } from "./order.ts";
import type { Seal, Side } from "./types.ts";

const seal = (id: string, pelage: Seal["pelage"], ...sides: Side[]): Seal => ({
  id, registerId: null, catalog: "c", code: id, name: id, pelage, marks: "", encounters: [],
  photos: sides.map((side, i) => ({ id: `${id}${i}`, url: "", side, width: 1, height: 1, credit: "", license: "" })),
});
const seals = [seal("a", "dark", "left", "right"), seal("b", "light", "front"), seal("c", "dark", "right"), seal("none", "dark")];
const ids = (list: { seal: Seal }[]) => list.map((c) => c.seal.id);

test("without suggestions every seal with a photo is offered, in catalog order", () => {
  expect(ids(candidates(seals, [], "right", null))).toEqual(["a", "b", "c"]);
});

test("suggested seals come first and the rest still follow", () => {
  const list = candidates(seals, [{ sealId: "c", photoId: "c0", probability: 0.7 }], "right", null);
  expect(ids(list)).toEqual(["c", "a", "b"]);
  expect(list[0]!.suggestion?.probability).toBe(0.7);
  expect(list[1]!.suggestion).toBeNull();
});

test("a coat colour narrows the list", () => {
  expect(ids(candidates(seals, [], "left", "light"))).toEqual(["b"]);
});

test("the same side is shown first, unless the matcher picked a photo", () => {
  expect(candidates(seals, [], "right", null)[0]!.photos.map((p) => p.id)).toEqual(["a1", "a0"]);
  const picked = candidates(seals, [{ sealId: "a", photoId: "a0", probability: null }], "right", null);
  expect(picked[0]!.photos[0]!.id).toBe("a0");
});

test("strength says less when it knows less", () => {
  const s = (probability: number | null) => strength({ sealId: "a", photoId: "a0", probability });
  expect([s(0.9), s(0.3), s(0.02), s(null), strength(null)]).toEqual(["Looks alike", "Possible", "Weak", "Suggested", ""]);
});

test("a box stays inside the photo and never turns inside out", () => {
  expect(drag(START, "move", 5, -5)).toEqual({ left: expect.closeTo(0.4), right: 1, top: 0, bottom: expect.closeTo(0.6) });
  const squeezed = drag(START, "nw", 5, 5);
  expect(bigEnough({ ...squeezed, right: squeezed.right + 1e-9, bottom: squeezed.bottom + 1e-9 })).toBe(true);
  expect(between(0.9, 0.8, -1, 0.1)).toEqual({ left: 0, top: 0.1, right: 0.9, bottom: 0.8 });
});
