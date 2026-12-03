// How the client's Messages is organised (2026-12-03, the Jorna-Client
// design): events first, then the vendor categories in one, then the chats.
// Pure, so the grouping rules are unit-tested rather than read off a page.
//
// Each chat says which event it's about and what kind of vendor it's with
// (backend DECISIONS #61). An older backend doesn't say, so the event falls
// back to the plan the chat or its booking belongs to.

import { categoryLabel, type BundleDetail, type ConversationSummary, type EventItem } from "./types";

/** The bucket for chats with no event: a question asked before one was named. */
export const NO_EVENT = "none";

/** Above this many vendor chats an event opens on its category tiles; at or
 *  below it, straight on the list, under category headings. */
export const CATEGORY_STEP_OVER = 6;

export type InboxCategory = {
  /** What the tile and the URL say: the category's label. */
  name: string;
  chats: ConversationSummary[];
  unread: number;
};

export type InboxEvent = {
  /** The event's id, or NO_EVENT. */
  key: string;
  name: string;
  date: string | null;
  dateEnd: string | null;
  location: string | null;
  /** The plan's group chats, pinned above everything else. */
  planChats: ConversationSummary[];
  /** Chats with one vendor, newest activity first. */
  vendorChats: ConversationSummary[];
  unread: number;
  /** When anything last happened in it, for ordering events. */
  latest: string;
};

export function activity(c: ConversationSummary): string {
  return c.last_message?.created_at || c.created_at || "";
}

export function isPlanChat(c: ConversationSummary): boolean {
  return c.subject_type === "bundle" || !c.subject_type;
}

export function categoryOf(c: ConversationSummary): string {
  return c.vendor_category ? categoryLabel(c.vendor_category) : "Other";
}

/** Plan → event and booking → event, from the client's plans. A plan from
 *  before events existed stands in for its own event, under its name. */
function planEvents(bundles: BundleDetail[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of bundles) {
    const event = b.event_id || b.event?.event_id || `plan:${b.bundle_id}`;
    out.set(`bundle:${b.bundle_id}`, event);
    for (const booking of b.bookings ?? []) out.set(`booking:${booking.booking_id}`, event);
  }
  return out;
}

export function eventKeyOf(c: ConversationSummary, fromPlans: Map<string, string>): string {
  return (
    c.event_id ||
    (c.bundle_id ? fromPlans.get(`bundle:${c.bundle_id}`) : undefined) ||
    (c.booking_id ? fromPlans.get(`booking:${c.booking_id}`) : undefined) ||
    NO_EVENT
  );
}

/** The client's chats, by event: events with something in them, the most
 *  recently active first, and the chats with no event last. */
export function inboxEvents(
  conversations: ConversationSummary[],
  events: EventItem[],
  bundles: BundleDetail[],
): InboxEvent[] {
  const fromPlans = planEvents(bundles);
  const known = new Map(events.map((e) => [e.event_id, e]));
  const planInfo = new Map<string, { name: string; date_iso?: string | null; location?: string | null }>();
  for (const b of bundles) {
    const key = b.event_id || b.event?.event_id || `plan:${b.bundle_id}`;
    const event = b.event?.event_id === key ? b.event : null;
    planInfo.set(key, {
      name: event?.name || b.event_name || b.name,
      date_iso: event?.date_iso,
      location: event?.location,
    });
  }
  const groups = new Map<string, InboxEvent>();
  for (const c of [...conversations].sort((a, b) => activity(b).localeCompare(activity(a)))) {
    const key = eventKeyOf(c, fromPlans);
    let group = groups.get(key);
    if (!group) {
      const event = known.get(key);
      const info = planInfo.get(key);
      group = {
        key,
        name:
          key === NO_EVENT
            ? "Not tied to an event yet"
            : event?.name || c.event_name || info?.name || "Your event",
        date: event?.date_iso ?? c.event_date ?? info?.date_iso ?? null,
        dateEnd: event?.date_end ?? c.event_date_end ?? null,
        location: event?.location ?? c.event_location ?? info?.location ?? null,
        planChats: [],
        vendorChats: [],
        unread: 0,
        latest: "",
      };
      groups.set(key, group);
    }
    (isPlanChat(c) ? group.planChats : group.vendorChats).push(c);
    group.unread += c.unread_count ?? 0;
    if (activity(c) > group.latest) group.latest = activity(c);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === NO_EVENT) return 1;
    if (b.key === NO_EVENT) return -1;
    return b.latest.localeCompare(a.latest);
  });
}

/** An event's vendor chats by category: unread first, then most recent. */
export function categoriesIn(event: InboxEvent): InboxCategory[] {
  const byName = new Map<string, InboxCategory>();
  for (const c of event.vendorChats) {
    const name = categoryOf(c);
    const cat = byName.get(name) ?? { name, chats: [], unread: 0 };
    cat.chats.push(c);
    cat.unread += c.unread_count ?? 0;
    byName.set(name, cat);
  }
  const latest = (cat: InboxCategory) => cat.chats.map(activity).sort().at(-1) ?? "";
  return [...byName.values()].sort(
    (a, b) => Number(b.unread > 0) - Number(a.unread > 0) || latest(b).localeCompare(latest(a)),
  );
}

export function needsCategoryStep(event: InboxEvent): boolean {
  return event.vendorChats.length > CATEGORY_STEP_OVER;
}

/** Where a chat lives: its event, and its category when that event has the
 *  category step. Null when the chat isn't in the list. */
export function placeOf(
  conversationId: string,
  inbox: InboxEvent[],
): { event: string; category: string | null } | null {
  for (const event of inbox) {
    if (event.planChats.some((c) => c.conversation_id === conversationId)) {
      return { event: event.key, category: null };
    }
    const chat = event.vendorChats.find((c) => c.conversation_id === conversationId);
    if (chat) return { event: event.key, category: needsCategoryStep(event) ? categoryOf(chat) : null };
  }
  return null;
}

/** "May 22–24, 2027", "Dec 12, 2026", or nothing. */
export function eventDates(date: string | null, dateEnd: string | null): string {
  if (!date) return "";
  const parse = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`);
  const start = parse(date);
  if (Number.isNaN(start.getTime())) return "";
  const full = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (!dateEnd || dateEnd.slice(0, 10) === date.slice(0, 10)) return full(start);
  const end = parse(dateEnd);
  if (Number.isNaN(end.getTime())) return full(start);
  if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
    return `${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })}–${end.getDate()}, ${end.getFullYear()}`;
  }
  return `${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${full(end)}`;
}
