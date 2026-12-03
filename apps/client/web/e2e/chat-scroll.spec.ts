import { test, expect, loginAs } from "./support/fixtures";
import { mockVendorDetail } from "./support/mock-data";

// A chat is one screen tall and only its messages scroll (2026-12-03). It used
// to call scrollIntoView on every 5s poll, which scrolled the whole window down
// and pushed the header and the chat's title off the screen.

const THREAD = {
  conversation_id: "c1",
  subject_type: "enquiry",
  booking_id: null,
  bundle_id: null,
  vendor_id: "vendor-1",
  name: "Lens and Light Studio",
  type: "direct",
  member_count: 2,
  members: [
    { user_id: "user-1", name: "Priya Shah" },
    { user_id: "vendor-user", name: "Lens and Light Studio" },
  ],
  unread_count: 0,
  has_inquiry: false,
  last_message: null,
  created_at: "2030-01-01T00:00:00Z",
};

function message(i: number) {
  const mine = i % 3 === 0;
  return {
    message_id: `m${i}`,
    conversation_id: "c1",
    sender_id: mine ? "user-1" : "vendor-user",
    sender_name: mine ? "Priya Shah" : "Lens and Light Studio",
    content: `Message number ${i} about the wedding weekend timeline.`,
    created_at: new Date(Date.UTC(2030, 0, 1, 10, i)).toISOString(),
    kind: "text",
  };
}

function mockChat(api: import("./support/api-mock").ApiMock, items: ReturnType<typeof message>[]) {
  api.get("/conversations/c1", THREAD);
  api.get("/conversations", [THREAD]);
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/conversations/c1/messages", () => ({ items, total: items.length, limit: 100, offset: 0 }));
  api.get("/vendors/vendor-1", mockVendorDetail({ business_name: "Lens and Light Studio" }));
}

const SIZES = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

for (const size of SIZES) {
  test(`at ${size.width}×${size.height} the chat fits the screen and the window never scrolls`, async ({ page, api }) => {
    await page.clock.install();
    await page.setViewportSize(size);
    await loginAs(page, api);
    mockChat(api, Array.from({ length: 40 }, (_, i) => message(i)));

    await page.goto("conversation/?id=c1");
    await expect(page.getByText("Message number 39")).toBeVisible();

    // Three poll cycles.
    await page.clock.runFor(16_000);

    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
    await expect(page.getByRole("heading", { name: "Lens and Light Studio" })).toBeInViewport();
    await expect(page.getByPlaceholder("Message…")).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("Message number 39")).toBeInViewport();
  });
}

test("reading further up, a new message shows a pill instead of moving the chat", async ({ page, api }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 720 });
  await loginAs(page, api);
  const items = Array.from({ length: 40 }, (_, i) => message(i));
  mockChat(api, items);

  await page.goto("conversation/?id=c1");
  await expect(page.getByText("Message number 39")).toBeVisible();

  const pane = page.getByTestId("message-pane");
  await pane.evaluate((el) => (el.scrollTop = 0));
  await page.clock.runFor(6_000);
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(0);

  items.push({ ...message(40), sender_id: "vendor-user", sender_name: "Lens and Light Studio" });
  await page.clock.runFor(6_000);
  await expect(page.getByRole("button", { name: "New messages ↓" })).toBeVisible();
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.getByRole("button", { name: "New messages ↓" }).click();
  await page.clock.runFor(1_000);
  await expect(page.getByText("Message number 40")).toBeInViewport();
});
