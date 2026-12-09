import { describe, expect, it } from "vitest";
import { choices, dollarsFromCents, shownPackage, shownTotal } from "./suggestions";
import type { SuggestedPackage, SuggestedSlot } from "./types";

const pkg = (id: string, cents: number | null): SuggestedPackage => ({
  service_id: id, service_name: id, vendor_id: `v-${id}`, vendor_name: id, price: 0, price_unit: null,
  price_cents: cents, image_url: null, rating: 0, num_reviews: 0, score: 0, matched_vibes: [],
  distance_miles: 1, stretched: false, usual_radius_miles: 25, on_event: false,
});
const slot = (name: string, pick: SuggestedPackage | null, alternatives: SuggestedPackage[] = []): SuggestedSlot => ({
  slot: name, share_cents: 0, pick, alternatives,
});

describe("shownPackage", () => {
  const s = slot("dj", pkg("a", 100), [pkg("b", 200)]);
  it("is the pick until swapped", () => expect(shownPackage(s, {})?.service_id).toBe("a"));
  it("is the alternative once swapped", () => expect(shownPackage(s, { dj: "b" })?.service_id).toBe("b"));
  it("ignores a swap to a package that isn't offered", () => expect(shownPackage(s, { dj: "zz" })?.service_id).toBe("a"));
  it("is null for a slot nothing fits", () => expect(shownPackage(slot("dhol", null), {})).toBeNull());
});

describe("shownTotal", () => {
  const slots = [slot("dj", pkg("a", 100_00), [pkg("b", 250_00)]), slot("venue", pkg("v", null)), slot("dhol", null)];
  it("adds the priced picks and names the unpriced ones", () =>
    expect(shownTotal(slots, {})).toEqual({ totalCents: 100_00, unpriced: ["venue"] }));
  it("follows a swap", () => expect(shownTotal(slots, { dj: "b" }).totalCents).toBe(250_00));
});

describe("choices", () => {
  const s = slot("dj", pkg("a", 1), [pkg("b", 2), pkg("c", 3)]);
  it("is the alternatives before a swap", () => expect(choices(s, {}).map((o) => o.service_id)).toEqual(["b", "c"]));
  it("puts the pick back among them after one", () =>
    expect(choices(s, { dj: "c" }).map((o) => o.service_id)).toEqual(["a", "b"]));
});

it("formats cents as whole dollars", () => expect(dollarsFromCents(1_234_56)).toBe("$1,235"));
