import { describe, expect, it } from "vitest";
import {
  NO_EVENT,
  categoriesIn,
  eventDates,
  inboxEvents,
  needsCategoryStep,
  placeOf,
} from "./messagesInbox";
import type { BundleDetail, ConversationSummary, EventItem } from "./types";

function chat(id: string, extra: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    conversation_id: id,
    subject_type: "enquiry",
    vendor_id: `v-${id}`,
    name: id,
    unread_count: 0,
    created_at: "2026-11-01T10:00:00Z",
    ...extra,
  };
}

const EVENTS = [
  { event_id: "wed", user_id: "u", name: "Priya & Arjun's Wedding", date_iso: "2027-05-22", date_end: "2027-05-24", location: "Edison, NJ" },
  { event_id: "bday", user_id: "u", name: "Anaya's 1st Birthday", date_iso: "2026-12-12", location: "Jersey City" },
] as EventItem[];

describe("inboxEvents", () => {
  it("groups by event, newest activity first, chats with no event last", () => {
    const inbox = inboxEvents(
      [
        chat("q", { last_message: { created_at: "2026-12-02T00:00:00Z" } }),
        chat("caterer", { event_id: "wed", unread_count: 2, last_message: { created_at: "2026-11-20T00:00:00Z" } }),
        chat("dj", { event_id: "bday", last_message: { created_at: "2026-11-25T00:00:00Z" } }),
        chat("plan", { subject_type: "bundle", vendor_id: null, event_id: "wed", unread_count: 1 }),
      ],
      EVENTS,
      [],
    );
    expect(inbox.map((e) => e.key)).toEqual(["bday", "wed", NO_EVENT]);
    const wedding = inbox[1];
    expect(wedding.name).toBe("Priya & Arjun's Wedding");
    expect(wedding.unread).toBe(3);
    expect(wedding.planChats.map((c) => c.conversation_id)).toEqual(["plan"]);
    expect(wedding.vendorChats.map((c) => c.conversation_id)).toEqual(["caterer"]);
    expect(inbox[2].name).toBe("Not tied to an event yet");
  });

  it("falls back to the plan's event when the backend doesn't say", () => {
    const bundles = [
      { bundle_id: "b1", event_id: "wed", bookings: [{ booking_id: "bk1" }] },
    ] as unknown as BundleDetail[];
    const inbox = inboxEvents(
      [chat("a", { subject_type: "booking", booking_id: "bk1" }), chat("p", { subject_type: "bundle", bundle_id: "b1" })],
      EVENTS,
      bundles,
    );
    expect(inbox).toHaveLength(1);
    expect(inbox[0].key).toBe("wed");
  });

  it("names an event it can't find from the chat itself", () => {
    const inbox = inboxEvents([chat("a", { event_id: "gone", event_name: "Sangeet" })], [], []);
    expect(inbox[0].name).toBe("Sangeet");
  });
});

describe("categoriesIn", () => {
  it("puts categories with unread first, then the most recent", () => {
    const [event] = inboxEvents(
      [
        chat("photo1", { event_id: "wed", vendor_category: "photography", last_message: { created_at: "2026-11-30T00:00:00Z" } }),
        chat("photo2", { event_id: "wed", vendor_category: "photography" }),
        chat("food", { event_id: "wed", vendor_category: "catering", unread_count: 1 }),
        chat("x", { event_id: "wed" }),
      ],
      EVENTS,
      [],
    );
    const cats = categoriesIn(event);
    expect(cats[0].chats.map((c) => c.conversation_id)).toEqual(["food"]);
    expect(cats.find((c) => c.chats.length === 2)?.chats.map((c) => c.conversation_id)).toEqual(["photo1", "photo2"]);
    expect(cats.some((c) => c.name === "Other")).toBe(true);
  });
});

describe("the category step", () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => chat(`c${i}`, { event_id: "wed", vendor_category: i % 2 ? "catering" : "dj" }));

  it("is only for events with more than six vendor chats", () => {
    expect(needsCategoryStep(inboxEvents(many(6), EVENTS, [])[0])).toBe(false);
    expect(needsCategoryStep(inboxEvents(many(7), EVENTS, [])[0])).toBe(true);
  });

  it("places a chat in its event, and its category when there's a step", () => {
    const small = inboxEvents(many(3), EVENTS, []);
    expect(placeOf("c1", small)).toEqual({ event: "wed", category: null });
    const big = inboxEvents(many(8), EVENTS, []);
    expect(placeOf("c1", big)?.category).toBeTruthy();
    expect(placeOf("nope", big)).toBeNull();
  });
});

describe("eventDates", () => {
  it("reads a range in one month, one day, and nothing", () => {
    expect(eventDates("2027-05-22", "2027-05-24")).toBe("May 22–24, 2027");
    expect(eventDates("2026-12-12", null)).toBe("Dec 12, 2026");
    expect(eventDates(null, null)).toBe("");
  });
});
