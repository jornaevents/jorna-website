import { test, expect, loginAs } from "./support/fixtures";
import { mockEventVendor } from "./support/mock-data";
import type { ApiMock } from "./support/api-mock";

// Directory listings on the event board (backend DECISIONS #77): a listing
// the client contacted sits in Inquiry as "Contacted", Contact opens its
// details, and Mark as booked / Booked elsewhere put a vendor booked outside
// Jorna on the board and in the budget.

const EVENT = {
  event_id: "event-1", user_id: "user-1", name: "Priya's Wedding", date_iso: "2099-05-22",
  location: "Edison, NJ", guest_count: 300, budget: 3000, services_needed: ["catering", "dj"],
};

const CONTACTED = mockEventVendor({
  id: "lst-1:catering", vendor_id: "lst-1", vendor_name: "Spice Route Catering", listing_type: "directory",
  category: "catering", service_id: null, service_name: null, stage: "inquiry", source: "contacted", label: "Contacted",
  price: { amount_cents: null, rate_cents: null, unit: null, source: "vendor", low: null, high: null },
  booking_id: null, conversation_id: null, contract_status: null, signed_at: null, payment_methods: null,
  next_action: { kind: "contact", vendor_id: "lst-1" },
});

const OUTSIDE = mockEventVendor({
  id: "outside-ob-1:dj", vendor_id: null, vendor_name: "DJ Rhythm", listing_type: "outside",
  category: "dj", service_id: null, service_name: null, stage: "booked", source: "outside", outside_booking_id: "ob-1",
  note: "Paid cash deposit", price: { amount_cents: 180000, rate_cents: null, unit: null, source: "outside", low: null, high: null },
  booking_id: null, conversation_id: null, contract_status: null, signed_at: null, payment_methods: null, next_action: null,
});

function mock(api: ApiMock, vendors: unknown[], open: string[]) {
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/events", [EVENT]);
  api.get("/events/event-1/vendors", {
    event_id: "event-1", open_categories: open, category_count: 2, booked_category_count: 0, committed_cents: 0, vendors,
  });
}

test("a contacted listing shows as Contacted; Contact reveals its details; Mark as booked records it", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api, [CONTACTED], ["dj"]);
  api.post("/vendors/lst-1/contact", {
    vendor_id: "lst-1", phone: "732-555-0100", email: null, website_url: null, instagram_username: null,
  });
  api.post("/events/event-1/outside-bookings", { outside_booking_id: "ob-2" });

  await page.goto("event/?id=event-1");
  const vendors = page.getByRole("region", { name: "Your vendors" });
  await expect(vendors.getByRole("listitem").filter({ hasText: "Spice Route Catering" })).toContainText("Contacted");

  const turn = page.getByRole("region", { name: "Your turn" });
  await expect(turn.getByText("Contact Spice Route Catering directly")).toBeVisible();
  await turn.getByRole("button", { name: "Contact" }).click();
  const drawer = page.getByRole("dialog", { name: "Spice Route Catering" });
  await drawer.getByRole("button", { name: "Show phone and email" }).click();
  await expect(drawer.getByText("732-555-0100")).toBeVisible();
  expect(api.requestsTo("POST", "/vendors/lst-1/contact")[0].body).toMatchObject({ event_id: "event-1", surface: "event_board" });
  await expect(drawer.getByRole("heading", { name: "Payment schedule" })).toHaveCount(0);

  await drawer.getByRole("button", { name: "Mark as booked" }).click();
  await drawer.getByLabel("Price agreed (optional)").fill("2,400");
  await drawer.getByLabel("Note (optional)").fill("Booked by phone");
  await drawer.getByRole("button", { name: "Mark as booked" }).click();
  await expect.poll(() => api.requestsTo("POST", "/events/event-1/outside-bookings").length).toBe(1);
  expect(api.requestsTo("POST", "/events/event-1/outside-bookings")[0].body).toMatchObject({
    vendor_id: "lst-1", service_key: "catering", price_cents: 240000, note: "Booked by phone",
  });
});

test("an open slot takes a vendor booked elsewhere by name", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api, [CONTACTED], ["dj"]);
  api.post("/events/event-1/outside-bookings", { outside_booking_id: "ob-1" });

  await page.goto("event/?id=event-1");
  const open = page.getByRole("region", { name: "Still to find" });
  await open.getByRole("button", { name: "Booked elsewhere" }).click();
  const drawer = page.getByRole("dialog", { name: "Add a vendor you booked elsewhere" });
  await drawer.getByLabel("Vendor name").fill("DJ Rhythm");
  await drawer.getByLabel("Price agreed (optional)").fill("1800");
  await drawer.getByRole("button", { name: "Mark as booked" }).click();
  await expect.poll(() => api.requestsTo("POST", "/events/event-1/outside-bookings").length).toBe(1);
  expect(api.requestsTo("POST", "/events/event-1/outside-bookings")[0].body).toMatchObject({
    vendor_id: null, vendor_name: "DJ Rhythm", service_key: "dj", price_cents: 180000,
  });
});

test("a vendor booked outside Jorna counts in the budget and can be removed", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api, [OUTSIDE], ["catering"]);
  api.delete("/events/event-1/outside-bookings/ob-1", {});

  await page.goto("event/?id=event-1&tab=budget");
  await expect(page.getByText("Booked outside Jorna")).toBeVisible();
  await expect(page.getByText("$1,800").first()).toBeVisible();

  await page.goto("event/?id=event-1");
  await page.getByRole("region", { name: "Your vendors" }).getByRole("button", { name: /DJ Rhythm/ }).click();
  const drawer = page.getByRole("dialog", { name: "DJ Rhythm" });
  await expect(drawer.getByText("You booked this vendor outside Jorna.")).toBeVisible();
  await expect(drawer.getByText("Paid cash deposit")).toBeVisible();
  await drawer.getByRole("button", { name: "Remove from event" }).click();
  await drawer.getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => api.requestsTo("DELETE", "/events/event-1/outside-bookings/ob-1").length).toBe(1);
});
