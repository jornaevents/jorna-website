import { test, expect, loginAs } from "./support/fixtures";
import { mockBundleBooking, mockBundleDetail, mockEventVendor } from "./support/mock-data";
import type { ApiMock, HandlerArgs } from "./support/api-mock";

// The event workspace (client redesign PR 4): an event's Overview — each
// vendor with one status and one next step, what's still to find, what needs
// the client, the budget — the vendor drawer, and editing the event.

const EVENT = {
  event_id: "event-1", user_id: "user-1", name: "Priya's Wedding", date_iso: "2099-05-22", date_end: "2099-05-24",
  location: "Edison, NJ", guest_count: 300, budget: 40000, services_needed: ["photography", "catering", "dj"],
};
const schedule = [
  { id: "dep", label: "Deposit", amount_cents: 100000, due_type: "on_signing", effective_due: "2020-01-01", marked_paid_at: null, confirmed_at: null },
  { id: "bal", label: "Balance", amount_cents: 150000, due_type: "before_event", effective_due: "2099-05-01", marked_paid_at: null, confirmed_at: null },
];

function mock(api: ApiMock) {
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/events", [EVENT]);
  api.get("/events/event-1/vendors", {
    event_id: "event-1", open_categories: ["dj"], category_count: 3, booked_category_count: 1, committed_cents: 250000,
    vendors: [
      mockEventVendor({ payment_schedule: schedule, next_action: { kind: "pay", booking_id: "bk-photo", installment_id: "dep", amount_cents: 100000, due_on: "2020-01-01" } }),
      mockEventVendor({ id: "vendor-cater:catering", vendor_id: "vendor-cater", vendor_name: "Royal Caterers", category: "catering", service_name: "Grand menu",
        stage: "negotiation", booking_id: "bk-cater", signed_at: null, contract_status: "sent", next_action: { kind: "review_contract", booking_id: "bk-cater", due_at: null } }),
    ],
  });
}

test("Overview separates client actions, vendor stages and open categories", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("event/?id=event-1");

  await expect(page.getByRole("heading", { level: 1, name: "Priya's Wedding" })).toBeVisible();
  await expect(page.getByText(/May 22, 2099 – May 24, 2099 · Edison, NJ · .*days to go/)).toBeVisible();
  await expect(page.getByText("1 of 3 vendors booked · $2,500 of $40,000 budget")).toBeVisible();
  const vendors = page.getByRole("region", { name: "Your vendors" });
  await expect(vendors.getByRole("listitem").filter({ hasText: "Lens & Light" })).toContainText("Booked");
  await expect(vendors.getByRole("listitem").filter({ hasText: "Royal Caterers" })).toContainText("Negotiation");
  await expect(vendors.getByRole("button", { name: "Pay", exact: true })).toHaveCount(0);
  await vendors.getByRole("button", { name: "Booked 1" }).click();
  await expect(vendors.getByText("Royal Caterers")).toHaveCount(0);

  const open = page.getByRole("region", { name: "Still to find" });
  await expect(open.getByRole("link", { name: "Find a vendor" })).toHaveAttribute("href", /marketplace\/?\?(category|service)=dj&event=event-1/);
  const turn = page.getByRole("region", { name: "Your turn" });
  await expect(turn.getByText("Deposit overdue for Lens & Light")).toBeVisible();
  await turn.getByRole("button", { name: "Review contract" }).click();
  await page.getByRole("dialog", { name: "Royal Caterers" }).getByRole("link", { name: "Review contract" }).click();
  await expect(page).toHaveURL(/\/contract\/?\?id=bk-cater$/);
});

test("Pay opens the vendor's payments, and a payment can be marked sent", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api);
  const contract = { booking_id: "bk-photo", signed_at: "2026-01-01T00:00:00Z", payment_schedule: schedule, vendor_venmo_handle: "@lensandlight", vendor_zelle_contact: null };
  api.get("/bookings/bk-photo", { booking_id: "bk-photo", contract_token: "tok-1" });
  api.post("/guest-bookings/tok-1/payments/dep/mark-paid", ({}: HandlerArgs) => ({
    ...contract,
    payment_schedule: [{ ...schedule[0], marked_paid_at: "2026-02-01T00:00:00Z" }, schedule[1]],
  }));
  await page.goto("event/?id=event-1");

  await page.getByRole("button", { name: "Pay", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Lens & Light" });
  await expect(drawer.getByRole("list", { name: "Progress" }).locator('[aria-current="step"]')).toContainText("Booked");
  await expect(drawer.getByText("@lensandlight")).toBeVisible();
  await drawer.getByRole("button", { name: /sent/i }).first().click();
  await expect.poll(() => api.requestsTo("POST", "/guest-bookings/tok-1/payments/dep/mark-paid").length).toBe(1);
  await expect(drawer.getByRole("link", { name: "View contract" })).toHaveAttribute("href", /contract\/?\?id=bk-photo$/);
});

test("Edit event saves, and a refused delete says why", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api);
  api.patch("/events/event-1", ({ route }: HandlerArgs) => ({ ...EVENT, ...route.request().postDataJSON() }));
  api.error("DELETE", "/events/event-1", 400, "This celebration still has 1 plan on it. Delete that first.");
  await page.goto("event/?id=event-1");

  await page.getByRole("button", { name: "Edit event" }).click();
  const drawer = page.getByRole("dialog", { name: "Edit event" });
  await drawer.getByRole("button", { name: "Delete event" }).click();
  await drawer.getByRole("button", { name: "Delete event" }).click();
  await expect(drawer.getByRole("alert")).toContainText("still has 1 plan on it");

  await drawer.getByLabel("Guests").fill("320");
  await drawer.getByRole("button", { name: "Save changes" }).click();
  await expect(drawer).toHaveCount(0);
  const [call] = api.requestsTo("PATCH", "/events/event-1");
  expect(call.body).toMatchObject({ guest_count: 320, date_end: "2099-05-24" });
});

test("an event with nothing on it yet offers suggestions for its open slots", async ({ page, api }) => {
  await loginAs(page, api);
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/events", [EVENT]);
  api.get("/events/event-1/vendors", { event_id: "event-1", open_categories: ["photography", "catering", "dj"], category_count: 3, booked_category_count: 0, committed_cents: 0, vendors: [] });
  await page.goto("event/?id=event-1");

  await expect(page.getByText("No vendors added yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Suggest vendors" })).toHaveAttribute("href", /suggest\/?\?event=event-1$/);
});

// A vendor waiting in the event as "Ready to send" gets an inquiry, not the old
// bundle request: the inquiry form, started from what the event knows.
test("Send inquiry opens the inquiry form filled from the event, then the row points to the chat", async ({ page, api }) => {
  await loginAs(page, api);
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/events", [{ ...EVENT, event_type: "Wedding" }]);
  let sentToVendor = false;
  api.get("/events/event-1/vendors", () => ({
    event_id: "event-1", open_categories: ["photography", "catering"], category_count: 3, booked_category_count: 0, committed_cents: 0,
    vendors: [mockEventVendor({
      id: "vendor-dj:dj", category: "dj", vendor_id: "vendor-dj", vendor_name: "Beat Bazaar", stage: "inquiry",
      source: sentToVendor ? "lead" : "plan_pick", service_id: "svc-b", service_name: "Reception set",
      booking_id: sentToVendor ? null : "bk-dj", signed_at: null, contract_status: null,
      conversation_id: sentToVendor ? "conv-dj" : null, next_action: sentToVendor ? null : { kind: "send_inquiry", booking_id: "bk-dj" },
    })],
  }));
  api.get("/services", {
    items: [
      { service_id: "svc-a", name: "Sangeet set", vendor_id: "vendor-dj", price: 1500, price_unit: "event" },
      { service_id: "svc-b", name: "Reception set", vendor_id: "vendor-dj", price: 2500, price_unit: "event" },
    ],
    total: 2, limit: 50, offset: 0,
  });
  api.post("/vendors/vendor-dj/inquiries", () => {
    sentToVendor = true;
    return { received: true, vendor_name: "Beat Bazaar", conversation_id: "conv-dj" };
  });

  await page.goto("event/?id=event-1");
  await page.getByRole("region", { name: "Your turn" }).getByRole("button", { name: "Send inquiry" }).click();
  await page.getByRole("dialog", { name: "Beat Bazaar" }).getByRole("button", { name: "Send inquiry" }).click();

  const sheet = page.getByRole("dialog", { name: "Send Beat Bazaar an inquiry" });
  await expect(sheet.getByLabel("Which event is this for?")).toHaveValue("event-1");
  await expect(sheet.getByLabel("Package")).toHaveValue("svc-b");
  await expect(sheet.getByLabel("Event date")).toHaveValue("May 22, 2099");
  await expect(sheet.getByLabel("What's the event?")).toHaveValue("Wedding");
  await expect(sheet.getByLabel("City & state")).toHaveValue("Edison, NJ");
  await sheet.getByRole("button", { name: "Send inquiry" }).click();
  await expect(sheet.getByRole("status")).toContainText("Beat Bazaar will reply in your messages");

  const [sent] = api.requestsTo("POST", "/vendors/vendor-dj/inquiries");
  expect(sent.body).toMatchObject({ service_id: "svc-b", event_id: "event-1", event_date_iso: "2099-05-22", event_type: "Wedding", location_city: "Edison", location_state: "NJ" });

  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Nothing needs you.", { exact: false })).toBeVisible();
  await page.getByRole("region", { name: "Your vendors" }).getByRole("button", { name: /Beat Bazaar/ }).click();
  await page.getByRole("dialog", { name: "Beat Bazaar" }).getByRole("link", { name: "Open chat" }).click();
  await expect(page).toHaveURL(/messages\/?\?c=conv-dj$/);
});

// Swapping a package doesn't book the replacement: it opens the inquiry form
// for that package's vendor with the package picked, and the old pick leaves
// the plan only once the inquiry has gone (backend DECISIONS #54).
test("Swap package sends an inquiry for the new package, then drops the old pick", async ({ page, api }) => {
  await loginAs(page, api);
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/events", [{ ...EVENT, event_type: "Wedding" }]);
  api.get("/events/event-1/vendors", {
    event_id: "event-1", open_categories: ["photography"], category_count: 3, booked_category_count: 0, committed_cents: 0,
    vendors: [mockEventVendor({
      id: "vendor-dj:dj", category: "dj", vendor_id: "vendor-dj", vendor_name: "Beat Bazaar", stage: "inquiry",
      source: "plan_pick", bundle_id: "bundle-1", plan_booking_id: "bk-dj", service_id: "svc-b", service_name: "Reception set",
      booking_id: "bk-dj", signed_at: null, contract_status: null, conversation_id: null,
      next_action: { kind: "send_inquiry", booking_id: "bk-dj" },
    })],
  });
  api.get("/bundles/bundle-1", mockBundleDetail({
    bookings: [mockBundleBooking({
      booking_id: "bk-dj", status: "pending", vendor_id: "vendor-dj", vendor_name: "Beat Bazaar",
      service_name: "Reception set", service_category: "dj", location: "Edison, NJ", date_iso: "2099-05-22",
    })],
  }));
  api.get("/services", {
    items: [
      { service_id: "svc-b", name: "Reception set", vendor_id: "vendor-dj", vendor_name: "Beat Bazaar", price: 2500, price_unit: "event" },
      { service_id: "svc-c", name: "Full night set", vendor_id: "vendor-dj2", vendor_name: "Night Shift DJs", price: 3000, price_unit: "event" },
    ],
    total: 2, limit: 50, offset: 0,
  });
  api.post("/vendors/vendor-dj2/inquiries", { received: true, vendor_name: "Night Shift DJs", conversation_id: "conv-dj2" });
  api.delete("/bundles/bundle-1/bookings/bk-dj", mockBundleDetail({ bookings: [] }));

  await page.goto("event/?id=event-1");
  await page.getByRole("region", { name: "Your turn" }).getByRole("button", { name: "Send inquiry" }).click();
  await page.getByRole("dialog", { name: "Beat Bazaar" }).getByRole("button", { name: "Swap package" }).click();

  const swap = page.getByRole("dialog", { name: "Swap this package" });
  await expect(swap.getByText("Full night set")).toBeVisible();
  // The package already in the slot isn't offered again.
  await expect(swap.getByText("Reception set")).toHaveCount(0);
  await swap.getByRole("button", { name: "Send inquiry" }).click();

  const sheet = page.getByRole("dialog", { name: "Send Night Shift DJs an inquiry" });
  await expect(sheet.getByLabel("Which event is this for?")).toHaveValue("event-1");
  await expect(sheet.getByLabel("Package")).toHaveValue("svc-c");
  // Nothing is booked by picking, and closing unsent leaves the plan alone.
  expect(api.requestsTo("POST", "/bookings")).toHaveLength(0);
  expect(api.requestsTo("DELETE", "/bundles/bundle-1/bookings/bk-dj")).toHaveLength(0);

  await sheet.getByRole("button", { name: "Send inquiry" }).click();
  await expect(sheet.getByRole("status")).toContainText("Night Shift DJs will reply in your messages");
  const [sent] = api.requestsTo("POST", "/vendors/vendor-dj2/inquiries");
  expect(sent.body).toMatchObject({ service_id: "svc-c", event_id: "event-1" });
  await expect.poll(() => api.requestsTo("DELETE", "/bundles/bundle-1/bookings/bk-dj").length).toBe(1);
  expect(api.requestsTo("POST", "/bookings")).toHaveLength(0);
});

test("a vendor's date-change request goes to that vendor's chat", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api);
  api.post("/conversations/photo-chat/details", { message_id: "message-1" });
  await page.goto("event/?id=event-1");

  await page.getByRole("region", { name: "Your vendors" }).getByRole("button", { name: /Lens & Light/ }).click();
  const drawer = page.getByRole("dialog", { name: "Lens & Light" });
  await drawer.getByRole("button", { name: "Request a date change" }).click();
  await drawer.getByLabel("Proposed date").fill("2099-06-01");
  await drawer.getByRole("button", { name: "Send date-change request" }).click();
  await expect(drawer.getByRole("status")).toContainText("sent in chat");
  expect(api.requestsTo("POST", "/conversations/photo-chat/details")[0].body).toMatchObject({
    field: "date", value: "2099-06-01",
  });
});

test("adding a category updates the event and refreshes Still to find", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api);
  let open = ["dj"];
  api.get("/events/event-1/vendors", () => ({
    event_id: "event-1", open_categories: open, category_count: open.length, booked_category_count: 0, committed_cents: 0, vendors: [],
  }));
  api.patch("/events/event-1", ({ route }: HandlerArgs) => {
    open = [...open, "mehndi"];
    return { ...EVENT, ...route.request().postDataJSON() };
  });
  await page.goto("event/?id=event-1");
  const missing = page.getByRole("region", { name: "Still to find" });
  await missing.getByRole("button", { name: "+ Add a category" }).click();
  const drawer = page.getByRole("dialog", { name: "Add a category" });
  await drawer.getByLabel("Category").selectOption("mehndi");
  await drawer.getByRole("button", { name: "Add category" }).click();
  await expect(missing.getByText("Mehndi", { exact: true })).toBeVisible();
  expect(api.requestsTo("PATCH", "/events/event-1")[0].body).toMatchObject({
    services_needed: ["photography", "catering", "dj", "mehndi"],
  });
});

test("cancelling a booked vendor asks why, tells them in chat, then cancels", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api);
  api.post("/conversations/photo-chat/messages", { message_id: "message-1" });
  api.post("/payments/bookings/:id/cancel", { message: "Cancelled", refund_cents: 0, vendor_cancellation_cents: 0, payment_status: "cancelled" });
  await page.goto("event/?id=event-1");

  await page.getByRole("region", { name: "Your vendors" }).getByRole("button", { name: /Lens & Light/ }).click();
  const drawer = page.getByRole("dialog", { name: "Lens & Light" });
  await drawer.getByRole("button", { name: "Cancel booking" }).click();
  await expect(drawer.getByRole("link", { name: "read them" })).toBeVisible();
  const confirm = drawer.getByRole("button", { name: "Confirm cancellation" });
  await expect(confirm).toBeDisabled();
  await drawer.getByLabel("Reason (sent to your vendor)").fill("We moved the date");
  await confirm.click();

  await expect.poll(() => api.requestsTo("POST", "/payments/bookings/bk-photo/cancel").length).toBe(1);
  expect(api.requestsTo("POST", "/conversations/photo-chat/messages")[0].body).toEqual({
    content: "I'm cancelling this booking. Reason: We moved the date",
  });
});
