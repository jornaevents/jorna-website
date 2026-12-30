import { test, expect, loginAs } from "./support/fixtures";
import { mockUser, mockVendorDetail } from "./support/mock-data";

// A directory listing (backend DECISIONS #77) looks like any vendor but takes
// no inquiry: clients get its contact details, and Jorna counts each view,
// reveal and tap.

const LISTING = mockVendorDetail({
  vendor_id: "lst-1",
  // Jorna's house account, not the signed-in client.
  user_id: "house",
  business_name: "Spice Route Catering",
  listing_type: "directory",
  email: null,
  phone: null,
  website_url: "https://spice.example",
  instagram_username: null,
  contact_available: { phone: true, email: true, website: true, instagram: false },
});

const PACKAGES = {
  items: [
    { service_id: "svc-typ", vendor_id: "lst-1", name: "Catering", price: 45, price_unit: "person", status: "active",
      media: [], price_source: "typical", price_low: 35, price_high: 60, listing_type: "directory" },
    { service_id: "svc-pub", vendor_id: "lst-1", name: "Chaat counter", price: 900, price_unit: "event", status: "active",
      media: [], price_source: "published", price_checked_on: "2026-12-01", listing_type: "directory" },
  ],
  total: 2,
  limit: 50,
  offset: 0,
};

function mockListing(api: Parameters<typeof loginAs>[1]) {
  api.get("/vendors/lst-1", LISTING);
  api.get("/services", PACKAGES);
  api.get("/reviews/vendor/lst-1", { items: [], total: 0, limit: 50, offset: 0 });
  api.post("/listings/lst-1/views", { counted: true });
  api.post("/listings/lst-1/taps", { counted: true });
}

test("a directory listing shows contact details instead of an inquiry, and counts the view", async ({ page, api }) => {
  mockListing(api);

  await page.goto("vendor/?id=lst-1");
  await expect(page.getByRole("heading", { name: "Spice Route Catering" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Send an inquiry/ })).toHaveCount(0);
  await expect(page.getByText("Typical in this area: $35 to $60")).toBeVisible();
  await expect(page.getByText("From their website, checked Dec 2026")).toBeVisible();
  await expect(page.getByText(/Prices are from Spice Route Catering's website or typical for the area/)).toBeVisible();
  await expect.poll(() => api.requestsTo("POST", "/listings/lst-1/views").length).toBe(1);
  expect(api.requestsTo("POST", "/listings/lst-1/views")[0].body).toMatchObject({ surface: "vendor_page" });

  // Signed out, the phone and email are behind a sign-in that comes back here.
  await page.getByRole("button", { name: "Sign in to see phone and email" }).click();
  await expect(page).toHaveURL(/\/app\/login\/\?next=%2Fclient%2Fvendor%2F%3Fid%3Dlst-1/);
});

test("signed in, Show phone and email reveals them and each tap is counted", async ({ page, api }) => {
  await loginAs(page, api, mockUser());
  mockListing(api);
  api.post("/vendors/lst-1/contact", {
    vendor_id: "lst-1",
    phone: "732-555-0100",
    email: "hi@spice.example",
    website_url: "https://spice.example",
    instagram_username: null,
  });

  await page.goto("vendor/?id=lst-1&event=evt-1");
  await page.getByRole("button", { name: "Show phone and email" }).click();
  await expect(page.getByText("732-555-0100")).toBeVisible();
  expect(api.requestsTo("POST", "/vendors/lst-1/contact")[0].body).toMatchObject({ event_id: "evt-1", surface: "vendor_page" });

  await expect(page.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:7325550100");
  await expect(page.getByRole("link", { name: "Email" })).toHaveAttribute("href", "mailto:hi@spice.example");
  await page.getByRole("link", { name: "Text" }).dispatchEvent("click");
  await expect.poll(() => api.requestsTo("POST", "/listings/lst-1/taps").length).toBe(1);
  expect(api.requestsTo("POST", "/listings/lst-1/taps")[0].body).toMatchObject({ method: "text" });
});

test("Is this your business? sends a removal request", async ({ page, api }) => {
  mockListing(api);
  api.post("/listings/lst-1/owner-requests", { received: true });

  await page.goto("vendor/?id=lst-1");
  await page.getByRole("button", { name: "Is this your business?" }).click();
  const sheet = page.getByRole("dialog", { name: "Is this your business?" });
  await sheet.getByLabel("Your name").fill("Owner");
  await sheet.getByLabel("Email").fill("owner@spice.example");
  await sheet.getByLabel("Remove it from Jorna").check();
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet.getByText("Thanks. Jorna will be in touch at owner@spice.example.")).toBeVisible();
  expect(api.requestsTo("POST", "/listings/lst-1/owner-requests")[0].body).toMatchObject({
    name: "Owner",
    action: "remove",
    website: "",
  });
});

test("a directory package page has the contact panel and a typical price", async ({ page, api }) => {
  mockListing(api);
  api.get("/services/svc-typ", { ...PACKAGES.items[0], vendor_name: "Spice Route Catering" });
  api.get("/reviews/service/svc-typ", { items: [], total: 0, limit: 50, offset: 0 });

  await page.goto("service/?id=svc-typ");
  await expect(page.getByText("Typical in this area: $35 to $60").locator("visible=true").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Send an inquiry/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in to see phone and email" }).locator("visible=true").first()).toBeVisible();
  await expect.poll(() => api.requestsTo("POST", "/listings/lst-1/views").length).toBe(1);
  expect(api.requestsTo("POST", "/listings/lst-1/views")[0].body).toMatchObject({ surface: "package_page", service_id: "svc-typ" });
});
