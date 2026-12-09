import { test, expect } from "./support/fixtures";

// For clients and For vendors (Figma, 2026-10): each draws its own header and
// footer, and every action has to land somewhere real — the client app for a
// client, this app's sign-up for a vendor. Pure layout is left to a manual
// pass; these pin the routing.
test.describe("landing pages (For clients / For vendors)", () => {
  test("For clients sends every action to the client app", async ({ page }) => {
    await page.goto("for-clients/");

    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Plan your celebration" })).toHaveAttribute(
      "href",
      /^https:\/\/[^/]+\/client\/login\/\?mode=register$/,
    );
    // The one sign-in, on this app (it sends a client on to their dashboard).
    await expect(header.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", /\/app\/login\/?$/);
    // Trailing slashes, so no 308 on the way there.
    await expect(header.getByRole("link", { name: "Find vendors" })).toHaveAttribute(
      "href",
      /^https:\/\/[^/]+\/client\/marketplace\/$/,
    );
    // A service chip opens the marketplace already filtered, by taxonomy key.
    await expect(page.getByRole("link", { name: "Catering", exact: true })).toHaveAttribute(
      "href",
      /\/client\/marketplace\/\?service=catering$/,
    );

    await header.getByRole("link", { name: "For vendors" }).click();
    await expect(page).toHaveURL(/\/for-vendors\/?$/);
  });

  test("For vendors signs a new vendor up in this app", async ({ page }) => {
    await page.goto("for-vendors/");

    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Join as a vendor" })).toHaveAttribute(
      "href",
      /\/login\/?\?mode=register&role=vendor$/,
    );
    // Vendor-side sign-in: an account with no vendor profile yet finishes setup.
    await expect(header.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", /\/login\/?\?role=vendor$/);
    await expect(page.getByRole("link", { name: "Create your vendor storefront" })).toHaveAttribute(
      "href",
      /\/login\/?\?mode=register&role=vendor$/,
    );

    await header.getByRole("link", { name: "For clients" }).click();
    await expect(page).toHaveURL(/\/for-clients\/?$/);
  });

  test("the shared site header stays on the app's other pages", async ({ page }) => {
    await page.goto("for-vendors/");
    await expect(page.getByRole("navigation", { name: "About Jorna" })).toHaveCount(0);

    await page.goto("how-it-works/");
    await expect(page.getByRole("navigation", { name: "About Jorna" })).toBeVisible();
  });

  test("vendors can browse features and enlarge screenshots", async ({ page }) => {
    await page.goto("for-vendors/");

    const business = page.getByRole("region", { name: "One workspace. Every next step." });
    const workspace = business.getByRole("tab", { name: "Workspace" });
    const leads = business.getByRole("tab", { name: "Leads & follow-ups" });
    const bookings = business.getByRole("tab", { name: "Bookings" });
    await expect(workspace).toHaveAttribute("aria-selected", "true");
    await expect(business.getByRole("button", { name: "Previous feature" })).toBeDisabled();

    await workspace.focus();
    await workspace.press("ArrowRight");
    await expect(leads).toBeFocused();
    await expect(leads).toHaveAttribute("aria-selected", "true");

    const enlarge = business.getByRole("button", { name: "Enlarge Leads & follow-ups screenshot" });
    await enlarge.click();
    const screenshot = page.getByRole("dialog", { name: "Leads & follow-ups" });
    await expect(screenshot).toBeVisible();
    await expect(screenshot.getByRole("img")).toHaveAttribute("src", /\/leads\.png$/);
    await page.keyboard.press("Escape");
    await expect(screenshot).toBeHidden();
    await expect(enlarge).toBeFocused();

    await page.getByRole("link", { name: "Bookings overview" }).click();
    await expect(page).toHaveURL(/#bookings$/);
    await expect(bookings).toHaveAttribute("aria-selected", "true");
    await expect(business.getByRole("button", { name: "Next feature" })).toBeDisabled();
  });
});
