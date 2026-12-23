import { test, expect, loginAs } from "./support/fixtures";
import { mockVendorDetail } from "./support/mock-data";
import type { ApiMock } from "./support/api-mock";

// Messages by event (2026-12-03, the Jorna-Client design): events, then the
// categories of a big one, then its chats beside the open one. Small events
// skip the categories; one event skips the event list.

const now = Date.now();
const at = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();

const WEDDING = { event_id: "wed", user_id: "user-1", name: "Priya & Arjun's Wedding", date_iso: "2031-05-22", date_end: "2031-05-24", location: "Edison, NJ" };
const BIRTHDAY = { event_id: "bday", user_id: "user-1", name: "Anaya's 1st Birthday", date_iso: "2030-12-12", location: "Jersey City" };

function chat(id: string, name: string, over: Record<string, unknown> = {}) {
  return {
    conversation_id: id, name, type: "direct", subject_type: "enquiry", bundle_id: null, booking_id: null,
    vendor_id: `v-${id}`, member_count: 2,
    members: [{ user_id: "user-1", name: "Priya" }, { user_id: `vu-${id}`, name }],
    unread_count: 0, has_inquiry: true,
    last_message: { content: `Hello from ${name}`, created_at: at(30) }, created_at: at(600), ...over,
  };
}

const WEDDING_CHATS = [
  chat("cater", "Royal Caterers", { event_id: "wed", vendor_category: "catering", unread_count: 2, last_message: { content: "Revised menu attached", created_at: at(5) } }),
  chat("dj", "DJ Raj Entertainment", { event_id: "wed", vendor_category: "dj" }),
  chat("lens", "Lens & Light Studio", { event_id: "wed", vendor_category: "photography" }),
  chat("kiran", "Kiran Collective", { event_id: "wed", vendor_category: "photography", unread_count: 1 }),
  chat("bloom", "Bloom & Diya Decor", { event_id: "wed", vendor_category: "decor" }),
  chat("henna", "Henna by Sana", { event_id: "wed", vendor_category: "mehndi_artist" }),
  chat("venue", "The Marigold", { event_id: "wed", vendor_category: "venues" }),
  chat("plan", "Priya & Arjun's Wedding", { event_id: "wed", subject_type: "bundle", vendor_id: null, type: "all_parties", member_count: 6, bundle_id: "b1" }),
];
const BIRTHDAY_CHATS = [
  chat("cake", "Royal Caterers", { event_id: "bday", vendor_category: "catering", unread_count: 1 }),
  chat("balloons", "Bloom & Diya Decor", { event_id: "bday", vendor_category: "decor" }),
];
const LOOSE = [chat("q", "Noor Storyhouse", { vendor_category: "photography" })];

function shell(api: ApiMock, convs: ReturnType<typeof chat>[], events: unknown[]) {
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/conversations", convs);
  api.get("/events", events);
  api.get("/bundles", []);
  for (const c of convs) {
    api.get(`/conversations/${c.conversation_id}`, c);
    api.get(`/conversations/${c.conversation_id}/messages`, {
      items: [
        { message_id: `${c.conversation_id}-1`, conversation_id: c.conversation_id, sender_id: `vu-${c.conversation_id}`,
          sender_name: c.name, content: `Hello from ${c.name}`, created_at: at(30), kind: "text" },
      ],
      total: 1, limit: 100, offset: 0,
    });
  }
  api.get("/vendors/:id", mockVendorDetail());
}

test("events, then a big event's categories, then its chats beside the open one", async ({ page, api }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, api);
  shell(api, [...WEDDING_CHATS, ...BIRTHDAY_CHATS, ...LOOSE], [WEDDING, BIRTHDAY]);

  await page.goto("messages/");
  await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
  await expect(page.getByText("4 unread", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Not tied to an event yet/ })).toBeVisible();
  await page.screenshot({ path: "test-results/messages-l1.png" });

  // Seven vendor chats: the wedding opens on its categories.
  await page.getByRole("button", { name: /Priya & Arjun's Wedding/ }).click();
  await expect(page).toHaveURL(/messages\/?\?event=wed$/);
  await expect(page.getByRole("button", { name: /Everyone on this plan/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Photography\s*2 vendor chats/ })).toBeVisible();
  await page.screenshot({ path: "test-results/messages-l2.png" });

  await page.getByRole("button", { name: /Photography/ }).click();
  await expect(page).toHaveURL(/cat=Photography/);
  const list = page.getByRole("navigation", { name: "Photography conversations" });
  await expect(list.getByRole("button")).toHaveCount(3); // back + two vendors
  await expect(page.getByRole("heading", { name: "Select a conversation" })).toBeVisible();

  await list.getByRole("button", { name: /Kiran Collective/ }).click();
  await expect(page).toHaveURL(/c=kiran/);
  const thread = page.getByRole("region", { name: "Chat with Kiran Collective" });
  await expect(thread.getByText("Hello from Kiran Collective").first()).toBeVisible();
  await expect(list).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.screenshot({ path: "test-results/messages-l3.png" });

  // Back to the categories, then to the events.
  await list.getByRole("button", { name: "Back to categories" }).click();
  await expect(page).toHaveURL(/messages\/?\?event=wed$/);
  await page.getByRole("button", { name: "← All events" }).click();
  await expect(page).toHaveURL(/messages\/?$/);
});

test("a small event goes straight to its chats, grouped by category", async ({ page, api }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, api);
  shell(api, [...WEDDING_CHATS, ...BIRTHDAY_CHATS], [WEDDING, BIRTHDAY]);

  await page.goto("messages/?event=bday");
  const list = page.getByRole("navigation", { name: "Anaya's 1st Birthday conversations" });
  await expect(list.getByRole("region", { name: "Catering" }).getByRole("button", { name: /Royal Caterers/ })).toBeVisible();
  await expect(list.getByRole("region", { name: "Decor" })).toBeVisible();
});

test("with one event there's no event list", async ({ page, api }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, api);
  shell(api, BIRTHDAY_CHATS, [BIRTHDAY]);

  await page.goto("messages/");
  await expect(page.getByRole("navigation", { name: "Anaya's 1st Birthday conversations" })).toBeVisible();
  await expect(page.getByRole("button", { name: "All events" })).toHaveCount(0);
});

test("a chat shows the vendor's photo when they have one (walkthrough #21)", async ({ page, api }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, api);
  const photo = "https://cdn.example.com/oasis.jpg";
  shell(
    api,
    [
      chat("cake", "Royal Caterers", {
        event_id: "bday",
        vendor_category: "catering",
        members: [{ user_id: "user-1", name: "Priya", pfp_url: "https://cdn.example.com/me.jpg" }, { user_id: "vu-cake", name: "Royal Caterers", pfp_url: photo }],
      }),
      BIRTHDAY_CHATS[1],
    ],
    [BIRTHDAY],
  );
  await page.route("https://cdn.example.com/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg'/>" }));

  await page.goto("messages/");
  const list = page.getByRole("navigation", { name: "Anaya's 1st Birthday conversations" });
  await expect(list.getByRole("button", { name: /Royal Caterers/ }).locator("img")).toHaveAttribute("src", photo);
  // No photo, the initial stays.
  await expect(list.getByRole("button", { name: /Bloom & Diya Decor/ }).locator("img")).toHaveCount(0);
});

test("an old chat link opens the chat in its place", async ({ page, api }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, api);
  shell(api, [...WEDDING_CHATS, ...BIRTHDAY_CHATS], [WEDDING, BIRTHDAY]);

  await page.goto("conversation/?id=lens");
  await expect(page).toHaveURL(/messages\/?\?c=lens$/);
  await expect(page.getByRole("region", { name: "Chat with Lens & Light Studio" })).toBeVisible();
  // Its category's list beside it.
  await expect(page.getByRole("navigation", { name: "Photography conversations" })).toBeVisible();
});

test("on a phone the list and the chat take turns, and the chat hides the tab bar", async ({ page, api }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, api);
  shell(api, BIRTHDAY_CHATS, [BIRTHDAY]);

  await page.goto("messages/");
  const tabs = page.getByRole("navigation", { name: "Primary" }).last();
  await expect(tabs).toBeVisible();
  await page.getByRole("button", { name: /Royal Caterers/ }).click();
  const thread = page.getByRole("region", { name: "Chat with Royal Caterers" });
  await expect(thread).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Anaya's 1st Birthday conversations" })).toBeHidden();
  await expect(tabs).toBeHidden();
  await expect(page.getByPlaceholder("Message…")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.screenshot({ path: "test-results/messages-phone-thread.png" });

  await thread.getByRole("button", { name: /Back to/ }).click();
  await expect(page.getByRole("navigation", { name: "Anaya's 1st Birthday conversations" })).toBeVisible();
  await expect(tabs).toBeVisible();
});
