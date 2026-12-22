import { test, expect, loginAs } from "./support/fixtures";
import { mockBundleBooking, mockBundleDetail } from "./support/mock-data";
import type { ApiMock } from "./support/api-mock";

// Messages grouped by event, and the single Account page (client redesign
// PR 8).

const now = new Date().toISOString();
const conv = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  conversation_id: id, name, type: "direct", subject_type: "enquiry", bundle_id: null, booking_id: null, member_count: 2,
  members: [{ user_id: "user-1", name: "Priya" }, { user_id: `v-${id}`, name }],
  unread_count: 0, last_message: { content: `Hello from ${name}`, created_at: now }, created_at: now, ...over,
});

function shell(api: ApiMock) {
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
}

test("chats sit under the event they belong to", async ({ page, api }) => {
  await loginAs(page, api);
  shell(api);
  api.get("/bundles", [
    mockBundleDetail({ bundle_id: "b-wed", event_name: "Priya's Wedding", bookings: [mockBundleBooking({ booking_id: "bk-1" })] }),
    mockBundleDetail({ bundle_id: "b-bday", event_name: "Anaya's Birthday", event_id: "event-2", bookings: [] }),
  ]);
  api.get("/conversations", [
    conv("c1", "Lens & Light", { subject_type: "booking", booking_id: "bk-1" }),
    conv("c2", "Tiny Table Catering", { subject_type: "bundle", bundle_id: "b-bday" }),
    conv("c3", "Bloom & Diya"),
  ]);
  await page.goto("messages/");

  // An older backend doesn't say which event a chat is for: its plan does.
  await expect(page.getByRole("button", { name: /Priya's Wedding\s*1 conversation/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Anaya's Birthday\s*1 conversation/ })).toBeVisible();
  // A question asked before anything was added to an event.
  await expect(page.getByRole("button", { name: /Not tied to an event yet/ })).toBeVisible();

  await page.getByRole("button", { name: /Priya's Wedding/ }).click();
  await expect(
    page.getByRole("navigation", { name: "Priya's Wedding conversations" }).getByRole("button", { name: /Lens & Light/ }),
  ).toBeVisible();
});

test("Account holds profile, password, notifications and privacy, with sign out and delete", async ({ page, api }) => {
  await loginAs(page, api);
  shell(api);
  api.get("/bundles", []);
  await page.goto("profile/");

  // The old profile hub sends its links on.
  await expect(page).toHaveURL(/\/account\/?$/);
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  await expect(page.getByLabel("First name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  // Deleting sits at the bottom of Profile; it still checks what would be
  // lost, then asks twice.
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("button", { name: "Delete my account permanently" })).toBeVisible();
  await page.getByRole("button", { name: "Keep my account" }).click();

  const sections = page.getByRole("navigation", { name: "Account sections" });
  await sections.getByRole("button", { name: "Password & sign-in" }).click();
  await expect(page.getByLabel("Current password")).toBeVisible();

  await sections.getByRole("button", { name: "Privacy" }).click();
  await expect(page.getByRole("link", { name: /Blocked people/ })).toHaveAttribute("href", /\/blocked\/?$/);
  // Light only: no dark mode switch without the flag.
  await expect(page.getByText("Dark mode")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete account" })).toHaveCount(0);
});

test("a chat with a booking points to the contract for prices and changes", async ({ page, api }) => {
  await loginAs(page, api);
  shell(api);
  api.get("/conversations/c1", conv("c1", "Lens & Light"));
  api.get("/conversations/c2", conv("c2", "Saffron Table", { subject_type: "booking", booking_id: "b2" }));
  api.get("/conversations", [conv("c1", "Lens & Light"), conv("c2", "Saffron Table", { subject_type: "booking", booking_id: "b2" })]);
  api.get("/conversations/c1/messages", { items: [], total: 0, limit: 100, offset: 0 });
  api.get("/conversations/c2/messages", { items: [], total: 0, limit: 100, offset: 0 });
  api.get("/bookings/b2", { booking_id: "b2", contract_token: null });

  // No booking yet: nothing to review.
  await page.goto("conversation/?id=c1");
  await expect(page.getByText("Lens & Light").first()).toBeVisible();
  await expect(page.getByText("Review prices and changes in your contract.")).toHaveCount(0);

  await page.goto("conversation/?id=c2");
  await expect(page.getByText("Review prices and changes in your contract.")).toBeVisible();
});


test("long previews and vendor names fit the inbox and chat at narrow and desktop widths", async ({ page, api }) => {
  test.setTimeout(60_000);
  await loginAs(page, api);
  shell(api);
  api.get("/bundles", []);
  const rows = [
    conv("long", "Studio".repeat(35), { vendor_id: "v1", unread_count: 9, last_message: { content: "message".repeat(140), created_at: now } }),
    conv("spaced", "A long spaced studio name ".repeat(12).trim(), { vendor_id: "v2", last_message: { content: "An ordinary long preview with spaces. ".repeat(30), created_at: now } }),
  ];
  api.get("/conversations", rows);
  for (const row of rows) {
    api.get(`/conversations/${row.conversation_id}`, row);
    api.get(`/conversations/${row.conversation_id}/messages`, { items: [], total: 0, limit: 100, offset: 0 });
  }
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("messages/");
    await expect(page.getByText("9", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    for (const row of rows) {
      await page.getByRole("navigation", { name: /conversations$/ }).getByRole("button").filter({ hasText: row.name }).click();
      await expect(page.getByRole("heading", { name: row.name, exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.getByRole("button", { name: "More options" }).click();
      await page.getByRole("button", { name: "Report this person" }).click({ trial: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.goto("messages/");
    }
  }
});
