import { test, expect, loginAs } from "./support/fixtures";
import { mockUser } from "./support/mock-data";

// Claiming a directory listing (backend DECISIONS #78): the page a claim link
// lands on, and the admin making the link.

const TOKEN = "tok_abcdefghijklmnop";
const preview = {
  vendor_id: "lst-1",
  business_name: "Spice Route Catering",
  city: "Edison",
  state: "NJ",
  services: ["catering"],
  website_url: "https://spice.example",
  package_count: 2,
  expires_at: "2027-01-30T12:00:00",
};

test.describe("claim a listing", () => {
  test("signed out, it shows the listing and keeps the link through sign-up", async ({ page, api }) => {
    api.post("/claims/preview", preview);
    await page.goto(`claim/?token=${TOKEN}`);
    await expect(page.getByRole("heading", { name: "Claim Spice Route Catering" })).toBeVisible();
    await expect(page.getByText("2 packages listed by Jorna")).toBeVisible();
    const signUp = page.getByRole("link", { name: "Create an account to claim it" });
    await expect(signUp).toHaveAttribute("href", /mode=register.*next=%2Fclaim%3Ftoken%3Dtok_abcdefghijklmnop/);
    expect(api.requestsTo("POST", "/claims/preview")[0].body).toEqual({ token: TOKEN });
  });

  test("signed in, claiming takes the listing and opens Overview", async ({ page, api }) => {
    await loginAs(page, api, mockUser({ is_vendor: false }));
    api.post("/claims/preview", preview);
    api.post("/claims", { vendor_id: "lst-1", business_name: "Spice Route Catering", claimed_at: "2026-12-31T12:00:00", prices_to_confirm: 2 });
    await page.goto(`claim/?token=${TOKEN}`);
    await page.getByRole("button", { name: "Claim this listing" }).click();
    await expect.poll(() => api.requestsTo("POST", "/claims").length).toBe(1);
    expect(api.requestsTo("POST", "/claims")[0].body).toEqual({ token: TOKEN });
    await expect(page).toHaveURL(/\/app\/overview\/?$/);
  });

  test("a used link says so", async ({ page, api }) => {
    api.error("POST", "/claims/preview", 410, "This listing has already been claimed.");
    await page.goto(`claim/?token=${TOKEN}`);
    await expect(page.getByRole("heading", { name: "We can't use this link" })).toBeVisible();
    await expect(page.getByText("This listing has already been claimed.")).toBeVisible();
  });
});
