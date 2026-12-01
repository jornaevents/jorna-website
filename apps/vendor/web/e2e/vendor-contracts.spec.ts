import { test, expect } from "./support/fixtures";
import { loginAs } from "./support/fixtures";
import { mockVendorBooking, mockVendorDetail } from "./support/mock-data";

// /contracts — the list of every contract a vendor has sent. Status wording
// comes from vendorPlan's contractStatus (unit-tested there); this covers the
// page's own logic: only contract bookings show, needs-you sorts first and
// filters, and the share link is recoverable after the fact.
test.describe("vendor contracts list (/contracts)", () => {
  const contract = (overrides: Record<string, unknown>) =>
    mockVendorBooking({
      user_id: null,
      client_name: null,
      is_guest_booking: true,
      status: "approved",
      amount_cents: 250000,
      ...overrides,
    });

  test("lists contracts by status, with no share link to copy", async ({ page, api }) => {
    await loginAs(page, api);
    const vendor = mockVendorDetail();
    api.get("/vendors/me", vendor);
    api.get(`/bookings/vendor/${vendor.vendor_id}`, {
      items: [
        contract({ booking_id: "c-unsigned", contract_token: "tok-unsigned", date_iso: "2026-10-01" }),
        contract({
          booking_id: "c-deposit",
          contract_token: "tok-deposit",
          guest_name: "Meera Iyer",
          signed_at: "2026-09-01T12:00:00Z",
          signer_name: "Meera Iyer",
          deposit_percent: 25,
          deposit_amount_cents: 62500,
          deposit_marked_paid_at: "2026-09-02T12:00:00Z",
          date_iso: "2026-12-01",
        }),
        // An ordinary marketplace booking — not a contract, must not show.
        mockVendorBooking({ booking_id: "b-market", client_name: "Priya Shah" }),
      ],
      total: 3,
      limit: 100,
      offset: 0,
    });

    await page.goto("contracts/");

    await expect(page.getByRole("heading", { name: "Contracts", level: 1 })).toBeVisible();
    // Contracts are sent from a lead or a chat, not started here (2026-11-07).
    await expect(page.getByRole("region", { name: "Template gallery" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Start from scratch/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Manage templates" })).toBeVisible();
    await expect(page.getByText("Priya Shah")).not.toBeVisible();

    // Needs-you sorts ahead of a contract still with the client.
    const rows = page.getByRole("region", { name: "Document library" }).locator("li");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Meera Iyer");
    await expect(rows.first().getByRole("link", { name: "Confirm deposit" })).toHaveAttribute(
      "href",
      "/app/my-bookings/?id=c-deposit",
    );
    await expect(rows.nth(1)).toContainText("Sent");
    // Sent or signed opens read-only.
    await expect(rows.nth(1).getByRole("link").first()).toHaveAttribute("href", /contracts\/view\/?\?id=c-unsigned/);

    await page.getByRole("tab", { name: /Waiting on client/ }).click();
    await expect(page.getByText("Meera Iyer")).not.toBeVisible();
    await expect(rows).toHaveCount(1);

    // Contracts go out in the chat (backend DECISIONS #48).
    await expect(rows.first().getByRole("button", { name: "Copy link" })).toHaveCount(0);
  });

  test("shows an empty state pointing at Messages and Leads", async ({ page, api }) => {
    await loginAs(page, api);
    const vendor = mockVendorDetail();
    api.get("/vendors/me", vendor);
    api.get(`/bookings/vendor/${vendor.vendor_id}`, { items: [], total: 0, limit: 100, offset: 0 });

    await page.goto("contracts/");

    await expect(page.getByRole("link", { name: "Open Messages" })).toHaveAttribute("href", /\/messages\/?$/);
    await expect(page.getByRole("link", { name: "Go to Leads" })).toHaveAttribute("href", /\/leads\/?$/);
    await expect(page.getByRole("link", { name: "Create your first contract" })).toHaveCount(0);
  });

  // ── Batch 5 of the contract fix plan (2026-10-26 staging test) ──

  test("every page of bookings is listed, with honest statuses and no dead draft links", async ({ page, api }) => {
    await loginAs(page, api);
    const vendor = mockVendorDetail();
    api.get("/vendors/me", vendor);
    const older = Array.from({ length: 100 }, (_, n) =>
      mockVendorBooking({ booking_id: `b-${n}`, client_name: `Client ${n}` }),
    );
    api.get(`/bookings/vendor/${vendor.vendor_id}`, ({ url }: { url: URL }) =>
      url.searchParams.get("offset") === "100"
        ? { items: [contract({ booking_id: "c-old", contract_token: "tok-old", guest_name: "Old Client", status: "rejected", contract_status: "voided" })], total: 101, limit: 100, offset: 100 }
        : {
            items: [
              contract({ booking_id: "c-draft", contract_token: "tok-draft", guest_name: "Draft Client", contract_status: "draft" }),
              contract({
                booking_id: "c-agreed", contract_token: "tok-agreed", guest_name: "Asha Rao", contract_status: "viewed",
                sent_at: "2026-10-26T13:10:00Z", hold_expires_at: "2099-01-01T00:00:00Z",
                negotiation: { turn: "client", round: 7, waiting_vendor: 0, waiting_client: 0 },
              }),
              ...older.slice(0, 98),
            ],
            total: 101,
            limit: 100,
            offset: 0,
          },
    );

    await page.goto("contracts/");
    // The contract on the second page is there too.
    const old = page.getByRole("listitem").filter({ hasText: "Old Client" });
    await expect(old).toContainText("Voided — its link no longer opens");
    await expect(page.getByRole("listitem").filter({ hasText: "Asha Rao" })).toContainText("Agreed — ready to sign");
    const draft = page.getByRole("listitem").filter({ hasText: "Draft Client" });
    await expect(draft.getByRole("button", { name: "Copy link" })).toHaveCount(0);
    await expect(draft.getByRole("link", { name: "View as client" })).toHaveCount(0);
  });
});


test("the last contract filter is reachable on a narrow screen", async ({ page, api }) => {
  await page.setViewportSize({ width: 320, height: 850 });
  await loginAs(page, api);
  const vendor = mockVendorDetail();
  api.get("/vendors/me", vendor);
  api.get(`/bookings/vendor/${vendor.vendor_id}`, { items: [], total: 0, limit: 100, offset: 0 });
  await page.goto("contracts/");
  const more = page.getByRole("button", { name: "Scroll Contract status tabs right" });
  await more.click();
  const last = page.getByRole("tab", { name: /Declined & void/ });
  await last.click();
  await expect(last).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
