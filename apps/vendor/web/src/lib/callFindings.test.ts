import { describe, expect, it } from "vitest";
import { emptyDraft, lineTotalCents, packageLine, type Draft } from "@jorna/shared/lib/contractDraft";
import { agreedPatch, findingLabel, findingPatch, type CallFinding } from "./callFindings";
import type { ServiceItem } from "./types";

const WEEKEND = {
  service_id: "pkg-weekend", name: "Full Weekend", price: 5450, price_unit: "event", included_hours: 8, status: "active",
  add_ons: [{ id: "addon-album", name: "Heirloom album", price: 650, price_unit: "event" }],
} as unknown as ServiceItem;
const DAY = { service_id: "pkg-day", name: "Wedding Day", price: 3200, price_unit: "event", status: "active", add_ons: [] } as unknown as ServiceItem;
const SERVICES = [WEEKEND, DAY];

function f(field: CallFinding["field"], value: string, extra: Partial<CallFinding> = {}): CallFinding {
  return { finding_id: `${field}-${value}`, field, value, ref_id: null, status: "agreed", said_by: "both", lines: [], ...extra };
}

function withPackage(service = WEEKEND): Draft {
  return { ...emptyDraft(), lines: [packageLine(service)] };
}

describe("findingLabel", () => {
  it("reads like the contract", () => {
    expect(findingLabel(f("times", "16:00-22:30"))).toBe("4:00 PM – 10:30 PM");
    expect(findingLabel(f("price", "5000/event"))).toBe("$5,000 per event");
    expect(findingLabel(f("price", "85/person"))).toBe("$85 per person");
    expect(findingLabel(f("guests", "150"))).toBe("150 guests");
    expect(findingLabel(f("deposit", "30"))).toBe("30% deposit");
    expect(findingLabel(f("cancellation_days", "30"))).toBe("Cancel up to 30 days before");
  });
});

describe("findingPatch", () => {
  it("uses Mentioned in chat's rules for the kinds it knows", () => {
    expect(findingPatch(f("date", "2027-05-22"), emptyDraft(), SERVICES)).toEqual({ dateIso: "2027-05-22" });
    expect(findingPatch(f("times", "16:00-22:00"), emptyDraft(), SERVICES)).toEqual({ timeStart: "16:00", timeEnd: "22:00" });
    expect(findingPatch(f("guests", "150"), emptyDraft(), SERVICES)).toEqual({ guestCount: "150" });
    const addon = findingPatch(f("addon", "Heirloom album", { ref_id: "addon-album" }), withPackage(), SERVICES);
    expect(addon?.lines?.some((l) => l.addonId === "addon-album")).toBe(true);
    const price = findingPatch(f("price", "5000/event", { ref_id: "pkg-weekend" }), withPackage(), SERVICES);
    expect(price?.lines?.[0].price).toBe("5000");
  });

  it("swaps the package, keeping its place on the contract", () => {
    const draft = withPackage(DAY);
    const patch = findingPatch(f("package", "Full Weekend", { ref_id: "pkg-weekend" }), draft, SERVICES);
    expect(patch?.lines?.[0].serviceId).toBe("pkg-weekend");
    expect(patch?.lines?.[0].key).toBe(draft.lines[0].key);
    expect(findingPatch(f("package", "Full Weekend", { ref_id: "pkg-weekend" }), withPackage(), SERVICES)).toBeNull();
    expect(findingPatch(f("package", "Gone", { ref_id: "pkg-gone" }), draft, SERVICES)).toBeNull();
  });

  it("prices a swapped-in package for the contract's hours and guests, not at a blank quantity", () => {
    const HOURLY = { service_id: "pkg-dj", name: "DJ", price: 200, price_unit: "hour", status: "active", add_ons: [] } as unknown as ServiceItem;
    const CATERING = { service_id: "pkg-food", name: "Dinner", price: 45, price_unit: "person", status: "active", add_ons: [] } as unknown as ServiceItem;
    const draft = { ...withPackage(DAY), timeStart: "17:00", timeEnd: "22:00", guestCount: "150" };
    const dj = findingPatch(f("package", "DJ", { ref_id: "pkg-dj" }), draft, [...SERVICES, HOURLY]);
    expect(dj?.lines?.[0]).toMatchObject({ serviceId: "pkg-dj", unit: "hour", quantity: "5", key: draft.lines[0].key });
    expect(lineTotalCents(dj!.lines![0])).toBe(100_000);
    const food = findingPatch(f("package", "Dinner", { ref_id: "pkg-food" }), draft, [...SERVICES, CATERING]);
    expect(food?.lines?.[0]).toMatchObject({ unit: "person", quantity: "150" });
  });

  it("adds the extra hours past a swapped-in package's included ones at its overtime rate", () => {
    const DJ4 = {
      service_id: "pkg-dj4", name: "DJ, 4 hours", price: 350, price_unit: "hour", included_hours: 4,
      overtime_rate_cents: 40000, status: "active", add_ons: [],
    } as unknown as ServiceItem;
    const draft = { ...withPackage(DAY), timeStart: "17:00", timeEnd: "23:00" };
    const patch = findingPatch(f("package", "DJ, 4 hours", { ref_id: "pkg-dj4" }), draft, [...SERVICES, DJ4]);
    expect(patch?.lines?.map((l) => [l.kind, l.quantity, l.price])).toEqual([
      ["package", "4", "350"],
      ["custom", "2", "400"],
    ]);
  });

  it("a swap takes the old package's extra hours and add-ons with it, and keeps the saved line's id", () => {
    const DJ4 = {
      service_id: "pkg-dj4", name: "DJ, 4 hours", price: 350, price_unit: "hour", included_hours: 4,
      overtime_rate_cents: 40000, status: "active", add_ons: [{ id: "addon-fog", name: "Fog", price: 100, price_unit: "event" }],
    } as unknown as ServiceItem;
    const PREMIUM = {
      service_id: "pkg-prem", name: "DJ Premium", price: 500, price_unit: "hour", included_hours: 4,
      overtime_rate_cents: 60000, status: "active", add_ons: [],
    } as unknown as ServiceItem;
    const services = [...SERVICES, DJ4, PREMIUM];
    const start = { ...emptyDraft(), timeStart: "17:00", timeEnd: "23:00" };
    const withDj = { ...start, ...findingPatch(f("package", "DJ, 4 hours", { ref_id: "pkg-dj4" }), start, services) } as Draft;
    withDj.lines = withDj.lines.map((l) => (l.kind === "package" ? { ...l, id: "line-1" } : l));
    withDj.lines.push({ ...withDj.lines[0], key: "fog", kind: "addon", addonId: "addon-fog", name: "Fog", id: undefined });
    const patch = findingPatch(f("package", "DJ Premium", { ref_id: "pkg-prem" }), withDj, services);
    expect(patch?.lines?.map((l) => [l.name, l.quantity, l.price])).toEqual([
      ["DJ Premium", "4", "500"],
      ["Extra hours (DJ Premium)", "2", "600"],
    ]);
    expect(patch?.lines?.[0].id).toBe("line-1");
  });

  it("sets the newer fields, and leaves what's already so", () => {
    expect(findingPatch(f("end_date", "2027-05-24"), emptyDraft(), SERVICES)).toEqual({ multiDay: true, dateEnd: "2027-05-24" });
    expect(findingPatch(f("location", "The Marigold, Edison NJ"), emptyDraft(), SERVICES)).toEqual({ location: "The Marigold, Edison NJ" });
    expect(findingPatch(f("cancellation_days", "30"), emptyDraft(), SERVICES)).toEqual({ cancellationDays: "30" });
    expect(findingPatch(f("overtime_rate", "200"), emptyDraft(), SERVICES)).toEqual({ overtimeRate: "200" });
    expect(findingPatch(f("location", "Here"), { ...emptyDraft(), location: "Here" }, SERVICES)).toBeNull();
  });

  it("turns a deposit into a deposit and balance schedule for the total", () => {
    const patch = findingPatch(f("deposit", "30"), withPackage(), SERVICES);
    expect(patch?.schedule?.map((p) => [p.label, p.amount])).toEqual([
      ["Deposit", "1635"],
      ["Final balance", "3815"],
    ]);
  });

  it("never applies a turned-down value", () => {
    expect(findingPatch(f("guests", "200", { status: "turned_down" }), emptyDraft(), SERVICES)).toBeNull();
    expect(findingPatch(f("special_request", "Vegetarian menu", { status: "turned_down" }), emptyDraft(), SERVICES)).toBeNull();
  });

  it("puts a request on the Special requests section, adding a line once it exists", () => {
    const first = findingPatch(f("special_request", "Five tiers, pink and white"), emptyDraft(), SERVICES);
    expect(first?.clauses).toEqual([expect.objectContaining({ title: "Special requests", body: "Five tiers, pink and white" })]);
    expect(first?.layout?.some((b) => b.id === first?.clauses?.[0].key)).toBe(true);
    const draft = { ...emptyDraft(), ...first } as Draft;
    const second = findingPatch(f("special_request", "Statue of the couple on top", { status: "proposed_by_client" }), draft, SERVICES);
    expect(second?.clauses?.[0].body).toBe("Five tiers, pink and white\nStatue of the couple on top");
    expect(second?.layout).toBeUndefined();
    expect(findingPatch(f("special_request", "five tiers, pink and white"), draft, SERVICES)).toBeNull();
  });
});

describe("agreedPatch", () => {
  it("applies only the agreed findings, each on top of the last", () => {
    const result = agreedPatch(
      [
        f("package", "Full Weekend", { ref_id: "pkg-weekend" }),
        f("addon", "Heirloom album", { ref_id: "addon-album" }),
        f("guests", "150"),
        f("date", "2027-06-01", { status: "proposed_by_client" }),
      ],
      withPackage(DAY),
      SERVICES,
    );
    expect(result?.used.map((x) => x.field)).toEqual(["package", "addon", "guests"]);
    expect(result?.patch.guestCount).toBe("150");
    expect(result?.patch.lines?.map((l) => l.serviceId ?? l.addonId)).toEqual(["pkg-weekend", "pkg-weekend"]);
    expect(result?.patch.lines?.[1].addonId).toBe("addon-album");
    expect(result?.patch.dateIso).toBeUndefined();
    expect(agreedPatch([f("guests", "150", { status: "unresolved" })], emptyDraft(), SERVICES)).toBeNull();
  });

  it("puts the times on before the package, whatever order the call found them in", () => {
    const HOURLY = { service_id: "pkg-dj", name: "DJ", price: 200, price_unit: "hour", status: "active", add_ons: [] } as unknown as ServiceItem;
    const result = agreedPatch(
      [f("package", "DJ", { ref_id: "pkg-dj" }), f("times", "17:00-23:00")],
      emptyDraft(),
      [...SERVICES, HOURLY],
    );
    expect(result?.patch).toMatchObject({ timeStart: "17:00", timeEnd: "23:00" });
    expect(result?.patch.lines?.[0]).toMatchObject({ serviceId: "pkg-dj", quantity: "6" });
  });
});
