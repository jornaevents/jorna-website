import { describe, expect, it } from "vitest";
import { eventVendorAction, eventVendorActions, eventVendorPrice } from "./eventVendors";
import type { EventVendor } from "./types";

function vendor(overrides: Partial<EventVendor> = {}): EventVendor {
  return {
    id: "vendor:catering", vendor_id: "vendor", vendor_name: "Royal Caterers", category: "catering",
    service_id: "menu", service_name: "Wedding menu", stage: "negotiation", source: "booking",
    price: { amount_cents: 250000, rate_cents: null, unit: null }, currency: "usd",
    booking_id: "booking", lead_id: null, conversation_id: "chat", plan_booking_id: null, bundle_id: null,
    signed_at: null, contract_status: "sent", payment_schedule: null, payment_methods: null,
    next_action: null, ...overrides,
  };
}

describe("event vendor actions", () => {
  it("puts due payments and expiring contracts ahead of replies and draft inquiries", () => {
    const rows = [
      vendor({ next_action: { kind: "send_inquiry", booking_id: "pick" } }),
      vendor({ next_action: { kind: "review_changes", booking_id: "later", due_at: "2099-03-02" } }),
      vendor({ next_action: { kind: "reply", conversation_id: "chat", received_at: null } }),
      vendor({ next_action: { kind: "review_contract", booking_id: "soon", due_at: "2099-03-01" } }),
      vendor(),
      vendor({ next_action: { kind: "pay", booking_id: "booking", installment_id: "deposit", amount_cents: 125000, due_on: "2020-03-01" } }),
    ];
    expect(eventVendorActions(rows).map(({ action }) => action.kind)).toEqual([
      "pay", "review_contract", "review_changes", "reply", "send_inquiry",
    ]);
  });

  it("shows the unit when the server can quote only a rate", () => {
    expect(eventVendorPrice(vendor({ price: { amount_cents: null, rate_cents: 1250, unit: "person" } }))).toMatch(/\$12\.50.*(person|guest)/i);
    expect(eventVendorPrice(vendor({ price: { amount_cents: 125000, rate_cents: null, unit: null } }))).toBe("$1,250");
  });

  it("includes direct payment details in the action", () => {
    const label = eventVendorAction(vendor({ payment_methods: { venmo: "@royal", zelle: null } }), {
      kind: "pay", booking_id: "booking", installment_id: null, amount_cents: 125000, due_on: "2020-03-01",
    });
    expect(label.title).toContain("overdue");
    expect(label.detail).toContain("Venmo @royal");
  });
});
