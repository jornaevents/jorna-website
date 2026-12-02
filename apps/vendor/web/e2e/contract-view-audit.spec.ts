import { test, expect, loginAs } from "./support/fixtures";
import { mockVendorBooking, mockVendorDetail } from "./support/mock-data";

const contract = (overrides: Record<string, unknown> = {}) => mockVendorBooking({
  booking_id: "c-audit",
  amount_cents: 180000,
  status: "approved",
  contract_status: "sent",
  signed_at: null,
  contract_token: "tok-audit",
  guest_name: "Meera Iyer",
  guest_email: "meera@example.com",
  guest_phone: "555-0100",
  document_title: "Reception agreement",
  line_items: [],
  payment_schedule: [],
  timeline: [],
  ...overrides,
});

test("payment rows and the next step update together and submit once", async ({ page, api }) => {
  await loginAs(page, api);
  const base = { due_type: "date", due_date: "2030-05-18", due_on: "2030-05-18", confirmed_at: null };
  const schedule = [
    { ...base, id: "dep", label: "Deposit", amount_cents: 60000, marked_paid_at: "2030-05-10T10:00:00Z" },
    { ...base, id: "bal", label: "Balance", amount_cents: 120000, marked_paid_at: null },
  ];
  let current = contract({ contract_status: "signed", signed_at: "2030-05-02", payment_schedule: schedule });
  api.get("/contracts/c-audit", () => current);
  api.post("/contracts/c-audit/payments/dep/confirm", () => {
    current = { ...current, payment_schedule: [{ ...schedule[0], confirmed_at: "2030-05-11" }, schedule[1]] } as typeof current;
    return current;
  });
  api.post("/contracts/c-audit/payments/bal/confirm", () => {
    current = { ...current, payment_schedule: schedule.map((payment) => ({ ...payment, confirmed_at: "2030-05-11" })) } as typeof current;
    return current;
  });

  await page.goto("contracts/view/?id=c-audit");
  const deposit = page.getByRole("listitem").filter({ hasText: "Deposit · $600.00" });
  const balance = page.getByRole("listitem").filter({ hasText: "Balance · $1,200.00" });
  await expect(deposit.getByText(/Due.*18.*2030/)).toBeVisible();
  await expect(deposit.getByRole("button", { name: "Not received" })).toBeVisible();
  await expect(balance.getByRole("button", { name: "Not received" })).toHaveCount(0);
  await expect(balance.getByText("Awaiting payment", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Payment received" }).selectOption("dep");
  await deposit.getByRole("button", { name: "Confirm received" }).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(deposit.getByText("Received", { exact: true })).toBeVisible();
  await expect(deposit.getByRole("button", { name: "Not received" })).toHaveCount(0);
  expect(api.requestsTo("POST", "/contracts/c-audit/payments/dep/confirm")).toHaveLength(1);
  await expect(page.getByRole("combobox", { name: "Payment received" }).locator("option[value=dep]")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Payment received" }).selectOption("bal");
  await page.getByRole("button", { name: "Confirm received", exact: true }).first().click();
  await expect(page.getByText("All payments received.")).toBeVisible();
  await expect(balance.getByText("Received", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm received", exact: true })).toHaveCount(0);
  expect(api.requestsTo("POST", "/contracts/c-audit/payments/bal/confirm")).toHaveLength(1);
});

test("document rows offer Send, Sign or View and scope utility actions to the row", async ({ page, api }) => {
  await loginAs(page, api);
  api.get("/contracts/c-audit", contract({ contract_status: "signed", signed_at: "2030-05-02" }));
  const doc = (document_id: string, title: string, status: string) => ({
    document_id, title, status, kind: "addendum", token: `token-${document_id}`,
    sections: [{ key: "scope", title: "Scope", body: "A second photographer is included." }],
  });
  const draft = doc("draft", "Lighting update", "draft");
  const sign = doc("sign", "Later finish", "awaiting_vendor");
  const sent = doc("sent", "Photography update", "sent");
  let items = [draft, sign, sent];
  api.get("/contracts/c-audit/documents", () => ({ items }));
  api.post("/contract-documents/draft/send", () => {
    const updated = { ...draft, status: "sent" };
    items = [updated, sign, sent];
    return updated;
  });
  await page.goto("contracts/view/?id=c-audit");
  const row = (title: string) => page.getByRole("listitem").filter({ has: page.getByText(title, { exact: true }) });
  const draftRow = row(draft.title);
  await expect(draftRow.getByText("Draft", { exact: true })).toHaveCount(1);
  const draftMenu = draftRow.getByRole("button", { name: "More actions for Lighting update" });
  await draftMenu.press("Enter");
  await expect(page.getByRole("menuitem", { name: "PDF" })).toBeFocused();
  await expect(page.getByRole("menuitem")).toHaveText(["PDF", "Edit", "Void"]);
  await page.keyboard.press("Escape");
  await expect(draftMenu).toBeFocused();
  await draftRow.getByRole("button", { name: "Send", exact: true }).click();
  await expect(draftRow.getByRole("button", { name: "View", exact: true })).toBeVisible();
  expect(api.requestsTo("POST", "/contract-documents/draft/send")[0].body).toEqual({ email_client: true });
  await row(sign.title).getByRole("button", { name: "Sign", exact: true }).click();
  await expect(row(sign.title).getByLabel("Your full legal name")).toBeVisible();
  await row(sign.title).getByRole("button", { name: "More actions for Later finish" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["PDF", "View as client"]);
  await page.keyboard.press("Escape");
  await row(sent.title).getByRole("button", { name: "View", exact: true }).click();
  await expect(row(sent.title).getByText("A second photographer is included.")).toBeVisible();
  await expect(row(sent.title).getByLabel("Signing link for manual delivery")).toHaveValue(/\?d=token-sent$/);
  await expect(page.getByRole("button", { name: "Copy link" })).toHaveCount(0);
});

test("activity orders visible events, expands and collapses, and keeps the fingerprint separate", async ({ page, api }) => {
  await loginAs(page, api);
  const event = (day: number, kind: string) => ({ at: `2030-05-${String(day).padStart(2, "0")}T12:00:00Z`, kind, actor: "vendor", detail: null });
  api.get("/contracts/c-audit", contract({
    contract_status: "signed", signed_at: "2030-05-09", signed_snapshot_sha256: "a".repeat(64),
    timeline: [
      event(1, "created"), event(8, "email_failed"), event(9, "posted_to_chat"),
      event(2, "sent"), event(7, "viewed"), event(3, "details_updated"),
    ],
  }));
  await page.goto("contracts/view/?id=c-audit");
  const activity = page.getByRole("region", { name: "Activity" });
  const rows = activity.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("Posted in your chat");
  await expect(rows.first().locator("time")).toHaveAttribute("datetime", "2030-05-09T12:00:00Z");
  await expect(rows.nth(1)).toContainText("Warning: Couldn't email the link to your client");
  await expect(activity.getByText(/fingerprint/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Signature details" })).toContainText("a".repeat(64));
  await activity.getByRole("button", { name: "Show all (6)" }).click();
  await expect(rows).toHaveCount(6);
  await expect(rows.last()).toContainText("Created");
  await activity.getByRole("button", { name: "Show less" }).click();
  await expect(rows).toHaveCount(4);
});

test("business name, contact placement, and contract controls work on a narrow screen", async ({ page, api }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await loginAs(page, api);
  api.get("/vendors/me", mockVendorDetail({ business_name: "Meadow Events Studio" }));
  api.get("/contracts/c-audit", contract({ contract_status: "draft", vendor_display_name: "Account Holder" }));
  await page.goto("contracts/view/?id=c-audit");
  const header = page.locator("header").filter({ has: page.getByRole("heading", { name: "Meera Iyer" }) });
  await expect(header.getByText("meera@example.com · 555-0100")).toBeVisible();
  await expect(page.getByText(/meera@example.com/)).toHaveCount(1);
  await expect(page.getByText(/This agreement is between Meadow Events Studio/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Payments" })).toHaveCount(0);
  const send = page.getByRole("button", { name: "Send in chat" });
  const more = page.getByRole("button", { name: "More actions", exact: true });
  const [primaryBox, menuBox] = await Promise.all([send.boundingBox(), more.boundingBox()]);
  expect(primaryBox).not.toBeNull();
  expect(menuBox).not.toBeNull();
  expect(Math.abs(primaryBox!.y - menuBox!.y)).toBeLessThan(6);
  expect(primaryBox!.width).toBeGreaterThan(menuBox!.width * 2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("the desktop rail spans the full contract page and its navigation stays sticky", async ({ page, api }) => {
  await page.setViewportSize({ width: 1360, height: 620 });
  await loginAs(page, api);
  api.get("/contracts/c-audit", contract());
  await page.goto("contracts/view/?id=c-audit");
  await expect(page.getByRole("heading", { name: "Reception agreement" })).toBeVisible();
  const rail = page.locator(".vendor-shell > aside");
  const { railHeight, shellHeight, background } = await rail.evaluate((element) => ({
    railHeight: element.getBoundingClientRect().height,
    shellHeight: element.parentElement!.getBoundingClientRect().height,
    background: getComputedStyle(element).backgroundColor,
  }));
  expect(railHeight).toBeGreaterThan(620);
  expect(railHeight).toBeCloseTo(shellHeight);
  expect(background).toBe("rgb(74, 23, 37)");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(rail.getByRole("link", { name: "Contracts" })).toBeInViewport();
});

test("the signed paper keeps the contract's recorded vendor display name", async ({ page, api }) => {
  await loginAs(page, api);
  api.get("/vendors/me", mockVendorDetail({ business_name: "Current business name" }));
  api.get("/contracts/c-audit", contract({
    contract_status: "signed",
    signed_at: "2030-05-02",
    vendor_display_name: "Business at signing",
  }));
  await page.goto("contracts/view/?id=c-audit");
  await page.getByText("Show signed contract", { exact: true }).click();
  await expect(page.getByText(/This agreement is between Business at signing/)).toBeVisible();
});

test("long event details wrap in the desktop header without moving the amount and status", async ({ page, api }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, api);
  const location = "The Glasshouse Grand Reception Pavilion, West Garden Entrance, 1200 North Lakeshore Drive, Chicago, Illinois";
  api.get("/contracts/c-audit", contract({ location }));
  await page.goto("contracts/view/?id=c-audit");
  const name = page.getByRole("heading", { name: "Meera Iyer" });
  const header = page.locator("header").filter({ has: name });
  const details = header.getByText(location, { exact: false });
  const amount = header.getByText("$1,800.00", { exact: true });
  const status = header.getByText("Sent", { exact: true });
  await expect(status).toBeVisible();
  const [nameBox, detailsBox, amountBox, statusBox] = await Promise.all(
    [name, details, amount, status].map((locator) => locator.boundingBox()),
  );
  expect(Math.abs(nameBox!.y - amountBox!.y)).toBeLessThan(4);
  expect(detailsBox!.height).toBeGreaterThan(30);
  expect(detailsBox!.x + detailsBox!.width).toBeLessThan(amountBox!.x);
  expect(Math.abs(amountBox!.x + amountBox!.width - statusBox!.x - statusBox!.width)).toBeLessThan(2);
});

for (const state of ["draft", "awaiting_vendor"] as const) {
  test(`${state} aligns the primary, secondary, and More actions responsively`, async ({ page, api }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAs(page, api);
    api.get("/contracts/c-audit", contract({ contract_status: state }));
    await page.goto("contracts/view/?id=c-audit");

    const draft = state === "draft";
    const primary = page.getByRole("button", { name: draft ? "Send in chat" : "Sign", exact: true });
    const secondary = draft
      ? page.getByRole("link", { name: "Edit contract", exact: true })
      : page.getByRole("button", { name: "Not yet / decline", exact: true });
    const more = page.getByRole("button", { name: "More actions", exact: true });
    const centers = async () => {
      await expect(primary).toBeVisible();
      return (await Promise.all([primary, secondary, more].map((action) => action.boundingBox())))
        .map((box) => ({ x: box!.x, right: box!.x + box!.width, y: box!.y + box!.height / 2, width: box!.width }));
    };
    let [main, other, menu] = await centers();
    expect(Math.abs(main.y - other.y)).toBeLessThan(3);
    expect(Math.abs(main.y - menu.y)).toBeLessThan(3);
    expect(other.x).toBeGreaterThanOrEqual(main.right);
    expect(menu.x).toBeGreaterThan(other.right);

    await page.setViewportSize({ width: 390, height: 844 });
    [main, other, menu] = await centers();
    expect(Math.abs(main.y - menu.y)).toBeLessThan(3);
    expect(other.y).toBeGreaterThan(main.y);
    expect(main.width).toBeGreaterThan(menu.width * 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
}
