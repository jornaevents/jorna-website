import { test, expect, loginAs } from "./support/fixtures";
import { mockBundleDetail } from "./support/mock-data";

// The client root used to be a second landing page; since the client app moved
// onto jornaevents.com (2026-10-29) it only sends people where they belong.
test.describe("client root", () => {
  test("a signed-out visitor goes to For clients on the main site", async ({ page }) => {
    await page.route("https://jornaevents.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "for clients" }),
    );
    await page.goto("");

    await expect(page).toHaveURL("https://jornaevents.com/app/for-clients/");
  });

  test("a signed-in client with a plan goes to their dashboard", async ({ page, api }) => {
    await loginAs(page, api);
    api.error("GET", "/vendors/me", 404, "Not a vendor");
    api.get("/bundles", [mockBundleDetail()]);
    api.get("/events", []);
    api.get("/conversations/unread-count", { unread_count: 0 });

    await page.goto("home/");

    await expect(page).toHaveURL(/\/client\/bundles\/?$/);
  });

  test("a client with a contract waiting goes to the chat it was sent in", async ({ page, api }) => {
    await loginAs(page, api);
    api.error("GET", "/vendors/me", 404, "Not a vendor");
    api.get("/bundles", []);
    api.get("/events", []);
    api.get("/conversations/unread-count", { unread_count: 1 });
    api.get("/conversations", [
      {
        conversation_id: "c-sign",
        name: "Oasis Palace",
        label: { stage: "negotiation", booking_id: "b1", service_name: "Grand Ballroom" },
        last_message: { content: "Oasis Palace sent you a contract to review and sign.", created_at: new Date().toISOString() },
      },
    ]);
    api.get("/conversations/c-sign", { conversation_id: "c-sign", name: "Oasis Palace" });
    api.get("/conversations/c-sign/messages", { items: [], total: 0, limit: 100, offset: 0 });

    await page.goto("home/");

    await expect(page).toHaveURL(/\/client\/conversation\/?\?id=c-sign$/);
  });

  test("a client with only an inquiry goes to My Events, not the planner", async ({ page, api }) => {
    await loginAs(page, api);
    api.error("GET", "/vendors/me", 404, "Not a vendor");
    api.get("/bundles", []);
    api.get("/events", []);
    api.get("/conversations/unread-count", { unread_count: 0 });
    api.get("/conversations", [
      { conversation_id: "c-ask", name: "Oasis Palace", label: { stage: "inquiry", booking_id: "b2", service_name: null } },
    ]);

    await page.goto("home/");

    await expect(page).toHaveURL(/\/client\/bundles\/?$/);
  });

  test("the client tabs have no Home beside My Events", async ({ page, api }) => {
    await loginAs(page, api);
    api.error("GET", "/vendors/me", 404, "Not a vendor");
    api.get("/bundles", []);
    api.get("/events", []);
    api.get("/conversations/unread-count", { unread_count: 0 });

    await page.goto("marketplace/");

    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link", { name: "My Events" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Home", exact: true })).toHaveCount(0);
  });
});
