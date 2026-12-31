import { test, expect, loginAs } from "./support/fixtures";
import { mockUser } from "./support/mock-data";

// The admin Listings page (backend DECISIONS #77): only admins, drafts with
// their flags and pin, a town picker for a draft with none, and approving.

function listing(over: Record<string, unknown> = {}) {
  return {
    vendor_id: "lst-1",
    listing_type: "directory",
    business_name: "Spice Route Catering",
    bio: "Gujarati catering.",
    specialties: ["catering"],
    city: "Edison",
    state: "NJ",
    address: null,
    latitude: 40.5044,
    longitude: -74.3488,
    travel_radius_miles: 30,
    public_phone: "732-555-0100",
    public_email: "hi@spice.example",
    website_url: "https://spice.example",
    instagram_username: null,
    metro: "nj",
    hidden: true,
    admin_notes: null,
    info_checked_on: "2026-12-28",
    sources: [{ field: "phone", url: "https://spice.example/contact" }],
    review_flags: [],
    package_count: 1,
    views_30d: 0,
    contacts_30d: 0,
    ...over,
  };
}

test.describe("admin listings", () => {
  test("someone who isn't an admin is sent to the dashboard", async ({ page, api }) => {
    await loginAs(page, api, mockUser({ is_vendor: true, is_admin: false }));
    await page.goto("admin/listings/");
    await expect(page).toHaveURL(/\/app\/overview\/?$/);
  });

  test("an admin reviews drafts: picks a town, approves", async ({ page, api }) => {
    await loginAs(page, api, mockUser({ is_admin: true }));
    const pinless = listing({
      vendor_id: "lst-2",
      business_name: "Nowhere DJ",
      city: null,
      state: null,
      latitude: null,
      longitude: null,
      specialties: ["dj"],
      review_flags: ["needs_town", "phone only on Instagram"],
    });
    api.get("/admin/listings", [listing(), pinless]);
    api.get("/admin/owner-requests", []);
    api.patch("/admin/listings/lst-2", { ...pinless, city: "Jersey City", state: "NJ", latitude: 40.71, longitude: -74.06 });
    api.post("/admin/listings/lst-1/approve", { ...listing(), hidden: false });

    await page.goto("admin/listings/");
    await expect(page.getByRole("heading", { name: "Directory listings" })).toBeVisible();
    await expect(page.getByText("No town: pick one before approving")).toBeVisible();
    await expect(page.getByText("phone only on Instagram")).toBeVisible();

    const nowhere = page.locator("article", { hasText: "Nowhere DJ" });
    await expect(nowhere.getByRole("button", { name: "Approve" })).toBeDisabled();
    await nowhere.getByLabel("Town").fill("Jersey City");
    await nowhere.getByLabel("State").fill("NJ");
    await nowhere.getByRole("button", { name: "Set town" }).click();
    await expect.poll(() => api.requestsTo("PATCH", "/admin/listings/lst-2").length).toBe(1);
    expect(api.requestsTo("PATCH", "/admin/listings/lst-2")[0].body).toMatchObject({ city: "Jersey City", state: "NJ" });

    await page.getByRole("button", { name: "Approve all 1 with nothing to check" }).click();
    await expect.poll(() => api.requestsTo("POST", "/admin/listings/lst-1/approve").length).toBe(1);
  });

  test("the list puts owner requests on top and sorts by contacts", async ({ page, api }) => {
    await loginAs(page, api, mockUser({ is_admin: true }));
    api.get("/admin/listings", [
      listing({ vendor_id: "a", business_name: "Quiet Decor", hidden: false, contacts_30d: 1 }),
      listing({ vendor_id: "b", business_name: "Busy Caterer", hidden: false, contacts_30d: 9 }),
    ]);
    api.get("/admin/owner-requests", [
      { request_id: "r1", vendor_id: "a", business_name: "Quiet Decor", name: "Owner", email: "o@x.com", phone: null,
        action: "remove", message: "Please take it down", created_at: null, handled_at: null },
    ]);
    api.patch("/admin/owner-requests/r1", {});

    await page.goto("admin/listings/");
    await page.getByRole("tab", { name: /All listings/ }).click();
    await expect(page.getByText("Owner wants to remove")).toBeVisible();
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toContainText("Busy Caterer");
    await page.getByRole("button", { name: "Mark handled" }).click();
    await expect.poll(() => api.requestsTo("PATCH", "/admin/owner-requests/r1").length).toBe(1);
  });

  test("a saved typical price stays in its row", async ({ page, api }) => {
    // The row used to go blank after saving, and saving a blank row clears it.
    await loginAs(page, api, mockUser({ is_admin: true }));
    const saved: Record<string, unknown>[] = [];
    api.get("/admin/listings", [listing()]);
    api.get("/admin/owner-requests", []);
    api.get("/admin/typical-prices", () => saved);
    api.get("/admin/typical-prices/published", []);
    api.put("/admin/typical-prices", () => {
      const range = {
        metro: "nj", service_key: "catering", price_unit: "person", low: 40, high: 90, note: null,
        updated_at: "2026-12-30T12:00:00",
      };
      saved.splice(0, saved.length, range);
      return { ...range, packages_repriced: 1 };
    });

    await page.goto("admin/listings/");
    await page.getByRole("tab", { name: "Typical prices" }).click();
    const row = page.locator("tbody tr").first();
    await row.getByPlaceholder("Low").fill("40");
    await row.getByPlaceholder("High").fill("90");
    await row.getByRole("combobox").selectOption("person");
    await row.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText(/saved, 1 package repriced/)).toBeVisible();
    await expect.poll(() => api.requestsTo("GET", "/admin/typical-prices").length).toBeGreaterThan(1);
    await expect(row.getByPlaceholder("Low")).toHaveValue("40");
    await expect(row.getByPlaceholder("High")).toHaveValue("90");
    await expect(row.getByRole("combobox")).toHaveValue("person");
  });

  test("an owner's claim request gets a claim link emailed to them", async ({ page, api }) => {
    await loginAs(page, api, mockUser({ is_admin: true }));
    const claims: Record<string, unknown>[] = [];
    api.get("/admin/listings", [listing({ hidden: false })]);
    api.get("/admin/owner-requests", [
      { request_id: "r1", vendor_id: "lst-1", business_name: "Spice Route Catering", name: "Owner", email: "o@x.com",
        phone: "732-555-0199", action: "claim", message: null, created_at: null, handled_at: null },
    ]);
    api.get("/admin/listings/lst-1", { ...listing({ hidden: false }), packages: [] });
    api.get("/vendors/categories", { categories: [] });
    api.get("/admin/listings/lst-1/stats", {
      views: 0, contacts: 0, clients: 0, contacts_with_event: 0, monthly: [],
      taps: { call: 0, text: 0, email: 0, website: 0, instagram: 0 },
      by_event_type: {}, by_event_month: {}, by_guest_count: {}, by_budget: {},
    });
    api.get("/admin/listings/lst-1/claims", () => claims);
    api.post("/admin/listings/lst-1/claims", () => {
      const row = { claim_id: "c1", vendor_id: "lst-1", email: "o@x.com", request_id: "r1", status: "open",
        created_at: "2026-12-31T12:00:00", expires_at: "2027-01-30T12:00:00", claimed_at: null };
      claims.splice(0, claims.length, row);
      return { ...row, claim_url: "https://jornaevents.com/app/claim?token=abc", email_sent: true };
    });

    await page.goto("admin/listings/");
    await page.getByRole("tab", { name: /All listings/ }).click();
    await page.getByRole("button", { name: "Send claim link" }).click();
    await expect(page).toHaveURL(/id=lst-1&request=r1/);
    await page.getByRole("button", { name: "Make and email it" }).click();
    await expect.poll(() => api.requestsTo("POST", "/admin/listings/lst-1/claims").length).toBe(1);
    expect(api.requestsTo("POST", "/admin/listings/lst-1/claims")[0].body).toEqual({ request_id: "r1", send_email: true });
    await expect(page.getByText("Emailed to o@x.com.")).toBeVisible();
    await expect(page.getByText("https://jornaevents.com/app/claim?token=abc")).toBeVisible();
  });
});
