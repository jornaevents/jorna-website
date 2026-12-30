import { centsMoney, shortDate, utcToday } from "./contract";
import { categoryLabel, priceUnitLabel, type EventVendor, type EventVendorAction, type EventVendorStage } from "./types";
import type { Tone } from "@/components/kit";

export const EVENT_STAGES: { key: EventVendorStage; label: string; tone: Tone }[] = [
  { key: "inquiry", label: "Inquiry", tone: "neutral" },
  { key: "negotiation", label: "Negotiation", tone: "gold" },
  { key: "booked", label: "Booked", tone: "green" },
];

export function eventVendorCategory(key: string) {
  if (key === "mehndi_artist") return "Mehndi";
  if (key === "bridal_makeup") return "Makeup";
  return categoryLabel(key);
}

export function eventVendorPrice(vendor: EventVendor) {
  const { amount_cents: total, rate_cents: rate, unit, source, low, high } = vendor.price;
  // A directory listing's price is the area's typical range, or none at all
  // (backend DECISIONS #77): never shown as the vendor's own figure.
  if (source === "on_request") return "Price on request";
  if (source === "typical" && low != null && high != null) {
    return `Typical $${Math.round(low).toLocaleString()} to $${Math.round(high).toLocaleString()}`;
  }
  if (source === "outside" && total == null) return "Booked outside Jorna";
  if (total != null) return centsMoney(total);
  return rate != null ? `${centsMoney(rate)}${unit ? ` ${priceUnitLabel(unit)}` : ""}` : "Price to be agreed";
}

export function eventVendorAction(vendor: EventVendor, action: EventVendorAction) {
  const name = vendor.vendor_name || "Your vendor";
  switch (action.kind) {
    case "send_inquiry":
      return { label: "Send inquiry", title: `Get in touch with ${name}`, detail: vendor.service_name };
    case "contact":
      return { label: "Contact", title: `Contact ${name} directly`, detail: "They aren't taking inquiries on Jorna yet." };
    case "reply":
      return { label: "Reply", title: `${name} replied to your inquiry`, detail: action.received_at ? shortDate(action.received_at.slice(0, 10)) : null };
    case "review_contract":
    case "review_changes":
      return {
        label: action.kind === "review_contract" ? "Review contract" : "Review changes",
        title: action.kind === "review_contract" ? `${name} sent a contract` : `${name} answered your changes`,
        detail: action.due_at ? `Date held until ${shortDate(action.due_at.slice(0, 10))}` : null,
      };
    case "pay": {
      const label = vendor.payment_schedule?.find((item) => item.id === action.installment_id)?.label ?? "Payment";
      const handles = [
        vendor.payment_methods?.venmo && `Venmo ${vendor.payment_methods.venmo}`,
        vendor.payment_methods?.zelle && `Zelle ${vendor.payment_methods.zelle}`,
      ].filter(Boolean);
      return {
        label: "Pay",
        title: `${label} ${action.due_on < utcToday() ? "overdue" : "due"} for ${name}`,
        detail: [`${centsMoney(action.amount_cents)} · ${shortDate(action.due_on)}`, ...handles].join(" · "),
      };
    }
  }
}

export function eventVendorActions(vendors: EventVendor[]) {
  function order(action: EventVendorAction): [number, string] {
    switch (action.kind) {
      case "pay": return [0, action.due_on];
      case "review_contract":
      case "review_changes": return [1, action.due_at ?? "9999"];
      case "reply": return [2, action.received_at ?? "9999"];
      case "send_inquiry":
      case "contact": return [3, ""];
    }
  }
  return vendors.flatMap((vendor) => vendor.next_action ? [{ vendor, action: vendor.next_action }] : [])
    .sort((a, b) => {
      const [aPriority, aDate] = order(a.action);
      const [bPriority, bDate] = order(b.action);
      return aPriority - bPriority || aDate.localeCompare(bDate);
    });
}
