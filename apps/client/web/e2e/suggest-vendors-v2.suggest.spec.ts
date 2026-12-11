import { test, expect, loginAs } from "./support/fixtures";
import type { ApiMock, HandlerArgs } from "./support/api-mock";
import { mockServiceTaxonomy } from "./support/mock-data";

// Suggest vendors v2 (backend DECISIONS #73), on its own dev server with
// NEXT_PUBLIC_SUGGESTIONS_ENABLED (playwright.config.ts). One plan for one
// function: the details are saved to the function, traditions and hearted
// photos to the event, then a pick per open slot to swap, add and undo.

const EVENT = {
  event_id: "event-1", user_id: "user-1", name: "Anaya's Birthday", date_iso: "2099-12-12", location: "Jersey City, NJ",
  guest_count: 60, budget: 5000, services_needed: ["photography", "floral_decor", "venue"],
};
const FN = { function_id: "fn-1", event_id: "event-1", name: "Reception", sort_order: 0, guest_count: null, address: null, location: null };
const pkg = (id: string, vendor: string, cents: number | null, extra = {}) => ({
  service_id: id, service_name: "Celebration package", vendor_id: `v-${id}`, vendor_name: vendor, price: 0, price_unit: "event",
  price_cents: cents, image_url: null, rating: 4.8, num_reviews: 12, score: 0.8, matched_vibes: [], distance_miles: 8.2,
  stretched: false, usual_radius_miles: 25, on_event: false, ...extra,
});
const PLAN = {
  run_id: "run-1", budget_cents: 500_000, total_cents: 360_000, over_cents: 0, unpriced_slots: ["venue"],
  slots: [
    { slot: "photography", share_cents: 0, pick: pkg("s-story", "Storybook Photo", 180_000, { matched_vibes: ["playful"] }),
      alternatives: [pkg("s-lens", "Lens & Light", 420_000, { stretched: true, distance_miles: 31 })] },
    { slot: "floral_decor", share_cents: 0, pick: pkg("s-bloom", "Bloom & Diya", 180_000), alternatives: [] },
    { slot: "venue", share_cents: 0, pick: pkg("s-hall", "Grand Hall", null), alternatives: [] },
  ],
};
const TAXONOMY = { ...mockServiceTaxonomy(), traditions: [{ key: "punjabi", label: "Punjabi" }, { key: "gujarati", label: "Gujarati" }] };

function mock(api: ApiMock, { event = EVENT, functions = [FN], board = [{ image_id: "img-1", image_url: "/x.jpg", words: ["playful"] }], plan = PLAN } = {}) {
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/events", [event]);
  // /suggest takes the open slots from the event's vendors (backend 0104).
  api.get("/events/:id/vendors", {
    event_id: event.event_id, vendors: [], open_categories: event.services_needed,
    category_count: event.services_needed.length, booked_category_count: 0, committed_cents: 0,
  });
  api.get("/bundles", []);
  api.get("/taxonomy", TAXONOMY);
  api.get("/events/:id/guests", { functions, guests: [], headcount: [], invite_link: null });
  api.get("/vibe-board", { images: board });
  api.patch("/functions/:id", ({ route }: HandlerArgs) => ({ ...FN, ...route.request().postDataJSON() }));
  api.post("/events/:id/functions", ({ route }: HandlerArgs) => ({ ...FN, function_id: "fn-new", ...route.request().postDataJSON() }));
  api.patch("/events/:id", ({ route }: HandlerArgs) => ({ ...event, ...route.request().postDataJSON() }));
  api.post("/events/:id/suggestions", plan);
  api.post("/events/:id/suggestions/accept", ({ route }: HandlerArgs) => {
    const body = route.request().postDataJSON();
    return { added: (body.add ?? []).map((id: string) => ({ service_id: id, booking_id: `bk-${id}` })), removed: body.remove ?? [] };
  });
}

test("saves the details, traditions and photos, then adds, swaps and undoes picks", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api);
  await page.goto("suggest/?event=event-1");

  // Details: no address yet, and the event has no venue, so it's required.
  await expect(page.getByRole("heading", { name: "Who's coming, and where?" })).toBeVisible();
  await expect(page.getByLabel("Guests")).toHaveValue("60");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Add the street address, so we can find vendors who travel there." })).toBeVisible();
  await page.getByLabel("Street address").fill("12 Maple Ave");
  await page.getByLabel("City", { exact: true }).fill("Jersey City");
  await page.getByLabel("State", { exact: true }).selectOption("NJ");
  await page.getByLabel("ZIP code").fill("07302");
  await page.getByLabel("Guests").fill("80");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByLabel("Total vendor budget")).toHaveValue("5000");
  const [fnPatch] = api.requestsTo("PATCH", "/functions/fn-1");
  expect(fnPatch.body).toEqual({ guest_count: 80, address: { line1: "12 Maple Ave", city: "Jersey City", state: "NJ", zip: "07302" } });
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("group", { name: "Traditions" }).getByRole("button", { name: "Punjabi" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Heart the photos that feel like you" })).toBeVisible();
  expect(api.requestsTo("PATCH", "/events/event-1")[0].body).toEqual({ traditions: ["punjabi"] });

  await page.getByRole("button", { name: "Photo: playful" }).click();
  await page.getByRole("button", { name: "Suggest vendors" }).click();
  await expect(page.getByRole("heading", { name: "Your vendors for Reception" })).toBeVisible();
  expect(api.requestsTo("PATCH", "/events/event-1")[1].body).toEqual({ vibe_picks: ["img-1"] });
  expect(api.requestsTo("POST", "/events/event-1/suggestions")[0].body).toEqual({
    function_id: "fn-1", budget: 5000, slots: ["photography", "floral_decor", "venue"],
  });

  // The total leaves the venue out, and says so.
  await expect(page.getByText("$3,600 of $5,000 budget")).toBeVisible();
  await expect(page.getByText("Within budget")).toBeVisible();
  await expect(page.getByText("Not counted yet: Venue — priced on request.")).toBeVisible();

  // Swapping in the alternative reprices the plan; swapping back is one tap.
  const photo = page.getByRole("listitem", { name: "Photography" });
  await expect(photo.getByText("Matches your playful look")).toBeVisible();
  await photo.getByRole("button", { name: "Lens & Light · $4,200" }).click();
  await expect(page.getByText("$6,000 of $5,000 budget")).toBeVisible();
  await expect(page.getByText("$1,000 over")).toBeVisible();
  await expect(photo.getByText("Farther than they usually travel (25 mi) — ask first.")).toBeVisible();
  await photo.getByRole("button", { name: "Storybook Photo · $1,800" }).click();
  await expect(page.getByText("$3,600 of $5,000 budget")).toBeVisible();

  // Add one, undo it, then add the lot.
  await photo.getByRole("button", { name: "Add", exact: true }).click();
  await expect(photo.getByText("Added")).toBeVisible();
  expect(api.requestsTo("POST", "/events/event-1/suggestions/accept")[0].body).toEqual({ function_id: "fn-1", run_id: "run-1", add: ["s-story"] });
  await page.getByRole("button", { name: "Add the other 2" }).waitFor();
  await photo.getByRole("button", { name: "Undo" }).click();
  await expect(photo.getByRole("button", { name: "Add", exact: true })).toBeVisible();
  expect(api.requestsTo("POST", "/events/event-1/suggestions/accept")[1].body).toEqual({ function_id: "fn-1", run_id: "run-1", remove: ["bk-s-story"] });

  await page.getByRole("button", { name: "Add all" }).click();
  await expect(page.getByRole("button", { name: "Back to Anaya's Birthday" })).toBeVisible();
  expect(api.requestsTo("POST", "/events/event-1/suggestions/accept")[2].body).toEqual({
    function_id: "fn-1", run_id: "run-1", add: ["s-story", "s-bloom", "s-hall"],
  });
});

test("with a venue booked and no functions yet, makes one and skips the address and photos", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api, { event: { ...EVENT, venue_latitude: 40.7, venue_longitude: -74.0 } as typeof EVENT, functions: [], board: [] });
  await page.goto("suggest/?event=event-1");

  await expect(page.getByText("Where it is (optional — we'll use your venue)")).toBeVisible();
  await page.getByLabel("Guests").fill("");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Add how many guests are coming." })).toBeVisible();
  await page.getByLabel("Guests").fill("45");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByLabel("Total vendor budget")).toBeVisible();
  expect(api.requestsTo("POST", "/events/event-1/functions")[0].body).toEqual({ name: "Anaya's Birthday", date_iso: "2099-12-12", guest_count: 45 });
  await page.getByRole("button", { name: "Continue" }).click();
  // Traditions, then no photo step: the board is empty.
  await expect(page.getByText("3 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Suggest vendors" }).click();
  await expect(page.getByRole("heading", { name: "Your vendors for Anaya's Birthday" })).toBeVisible();
  expect(api.requestsTo("POST", "/events/event-1/suggestions")[0].body).toMatchObject({ function_id: "fn-new" });
});

test("a package already on the event isn't offered to add again", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api, {
    plan: { ...PLAN, slots: [{ ...PLAN.slots[1], pick: pkg("s-bloom", "Bloom & Diya", 180_000, { on_event: true }) }, PLAN.slots[0]] },
  });
  await page.goto("suggest/?event=event-1");
  await page.getByLabel("Street address").fill("12 Maple Ave");
  await page.getByLabel("City", { exact: true }).fill("Jersey City");
  await page.getByLabel("State", { exact: true }).selectOption("NJ");
  await page.getByLabel("ZIP code").fill("07302");
  for (const step of ["Continue", "Continue", "Continue"]) await page.getByRole("button", { name: step }).click();
  await page.getByRole("button", { name: "Skip" }).click();

  const decor = page.getByRole("listitem", { name: "Floral & Decor" });
  await expect(decor.getByText("On your event")).toBeVisible();
  await expect(decor.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add all" }).click();
  await expect.poll(() => api.requestsTo("POST", "/events/event-1/suggestions/accept")[0]?.body).toEqual({
    function_id: "fn-1", run_id: "run-1", add: ["s-story"],
  });
  expect(api.requestsTo("PATCH", "/events/event-1").at(-1)?.body).toEqual({ vibe_picks: [] });
});

test("a saved photo or tradition that's since been taken off isn't sent back", async ({ page, api }) => {
  await loginAs(page, api);
  mock(api, {
    event: { ...EVENT, venue_latitude: 40.7, venue_longitude: -74.0, traditions: ["punjabi", "retired"], vibe_picks: ["img-gone", "img-1"] } as typeof EVENT,
  });
  await page.goto("suggest/?event=event-1");
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("group", { name: "Traditions" }).getByRole("button", { name: "Punjabi" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("button", { name: "Photo: playful" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Suggest vendors" }).click();
  await expect(page.getByRole("heading", { name: "Your vendors for Reception" })).toBeVisible();
  expect(api.requestsTo("PATCH", "/events/event-1").map((r) => r.body)).toEqual([{ traditions: ["punjabi"] }, { vibe_picks: ["img-1"] }]);
});
