// Directory listings on the client side (backend DECISIONS #77): vendors
// Jorna lists from public information before they join. They look like any
// vendor, but take no inquiry or message: clients get their contact details
// instead, and every view, reveal and tap is counted so the numbers can be
// shown to vendors later.

import type { ServiceItem, VendorDetail, VendorSearchItem } from "./types";

export function isDirectory(x: { listing_type?: string | null } | null | undefined): boolean {
  return x?.listing_type === "directory";
}

type Priced = Pick<ServiceItem, "price_source" | "price_checked_on" | "price_low" | "price_high">;

const dollars = (n: number) => `$${Math.round(n).toLocaleString()}`;

function checkedDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

/** A directory price's own words, or null for a vendor's own price (shown
 *  as always). "typical" and "on_request" replace the number; "published"
 *  sits under it. */
export function priceNote(p: Priced): { replaces: boolean; text: string } | null {
  switch (p.price_source) {
    case "typical":
      return p.price_low != null && p.price_high != null
        ? { replaces: true, text: `Typical in this area: ${dollars(p.price_low)} to ${dollars(p.price_high)}` }
        : { replaces: true, text: "Price on request" };
    case "on_request":
      return { replaces: true, text: "Price on request" };
    case "published": {
      const when = checkedDate(p.price_checked_on);
      return { replaces: false, text: when ? `From their website, checked ${when}` : "From their website" };
    }
    default:
      return null;
  }
}

/** The short form for cards: "Typical $3,000 to $6,000" or "Price on request". */
export function cardPrice(p: Priced): string | null {
  if (p.price_source === "on_request") return "Price on request";
  if (p.price_source === "typical") {
    return p.price_low != null && p.price_high != null
      ? `Typical ${dollars(p.price_low)} to ${dollars(p.price_high)}`
      : "Price on request";
  }
  return null;
}

/** The same fields as a search row names them. */
export function searchPriced(r: VendorSearchItem): Priced {
  return { price_source: r.price_source, price_checked_on: r.price_checked_on, price_low: r.price_low, price_high: r.price_high };
}

const VISITOR_KEY = "jorna_visitor";

/** A random id this browser keeps, so a signed-out visitor's views count
 *  once a day (backend listing_contacts). Not tied to anything else. */
export function visitorId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export type ContactSurface = "vendor_page" | "package_page" | "card" | "suggestions" | "event_board";

export function contactable(v: VendorDetail): boolean {
  const c = v.contact_available;
  return Boolean(c && (c.phone || c.email || c.website || c.instagram));
}
