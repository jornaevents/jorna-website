import { test, expect, loginAs } from "./support/fixtures";
import { mockVendorBooking } from "./support/mock-data";

const contract = (overrides: Record<string, unknown> = {}) => mockVendorBooking({
  booking_id: "c-menu",
  amount_cents: 140000,
  status: "approved",
  contract_status: "sent",
  signed_at: null,
  contract_token: "tok-menu",
  guest_name: "Meera Iyer",
  line_items: [],
  payment_schedule: [],
  timeline: [],
  ...overrides,
});

const states = [
  ["draft", ["Download PDF", "Edit contract", "Void"]],
  ["sent", ["View as client", "Download PDF", "Edit contract", "Send again & hold longer", "Void"]],
  ["viewed", ["View as client", "Download PDF", "Edit contract", "Send again & hold longer", "Void"]],
  ["awaiting_vendor", ["View as client", "Download PDF"]],
  ["signed", ["View as client", "Download signed PDF", "Add an addendum", "Cancellation agreement"]],
  ["expired", ["View as client", "Download PDF", "Edit contract", "Void"]],
  ["declined", ["Download PDF"]],
  ["voided", ["Download PDF"]],
] as const;

for (const [status, items] of states) {
  test(`shows only the applicable actions for ${status}`, async ({ page, api }) => {
    await loginAs(page, api);
    api.get("/contracts/c-menu", contract({
      contract_status: status,
      signed_at: status === "signed" ? "2030-05-02T12:00:00Z" : null,
    }));
    api.get("/contracts/c-menu/documents", { items: [] });
    await page.goto("contracts/view/?id=c-menu");

    await page.getByRole("button", { name: "More actions" }).click();
    const menu = page.getByRole("menu", { name: "Contract actions" });
    await expect(menu.getByRole("menuitem")).toHaveText([...items]);

    if (status === "draft" || status === "sent" || status === "viewed" || status === "expired") {
      const route = status === "draft" ? /contracts\/new\/?\?edit=c-menu$/ : /contracts\/changes\/?\?id=c-menu$/;
      await expect(menu.getByRole("menuitem", { name: "Edit contract" })).toHaveAttribute("href", route);
      if (status !== "expired") {
        await expect(page.getByRole("link", { name: "Edit contract" })).toHaveAttribute("href", route);
      }
    }
    if (status === "sent") {
      await expect(menu.getByRole("menuitem", { name: "View as client" })).toHaveAttribute("target", "_blank");
    }
    if (status === "signed") {
      await expect(page.getByRole("link", { name: "Add an addendum" })).toHaveCount(0);
    }
  });
}

test("opens and dismisses the menu by keyboard and outside click on a narrow viewport", async ({ page, api }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await loginAs(page, api);
  api.get("/contracts/c-menu", contract());
  await page.goto("contracts/view/?id=c-menu");
  const trigger = page.getByRole("button", { name: "More actions" });
  const menu = page.getByRole("menu", { name: "Contract actions" });
  await trigger.focus();
  await trigger.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "View as client" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Void" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(menu).toHaveCount(0);

  await trigger.click();
  await trigger.click();
  await expect(menu).toHaveCount(0);

  await trigger.click();
  await page.getByRole("heading", { name: "Meera Iyer" }).click();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("resends through the existing send endpoint and refreshes the hold", async ({ page, api }) => {
  await loginAs(page, api);
  let current = contract({ hold_expires_at: "2030-05-08" });
  api.get("/contracts/c-menu", () => current);
  api.post("/contracts/c-menu/send", () => {
    current = contract({ hold_expires_at: "2030-05-19" });
    return current;
  });
  await page.goto("contracts/view/?id=c-menu");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Send again & hold longer" }).click();
  await expect(page.getByText(/The hold expires on.*19/)).toBeVisible();
  const calls = api.requestsTo("POST", "/contracts/c-menu/send");
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toEqual({ email_client: true });
});

test("only voids after confirmation", async ({ page, api }) => {
  await loginAs(page, api);
  let current = contract();
  api.get("/contracts/c-menu", () => current);
  api.post("/contracts/c-menu/void", () => {
    current = contract({ status: "rejected", contract_status: "voided" });
    return current;
  });
  await page.goto("contracts/view/?id=c-menu");
  const trigger = page.getByRole("button", { name: "More actions" });
  const confirmation = page.getByRole("group", { name: "Confirm void" });

  await trigger.click();
  await page.getByRole("menuitem", { name: "Void" }).click();
  await expect(confirmation.getByRole("button", { name: "Keep it" })).toBeFocused();
  expect(api.requestsTo("POST", "/contracts/c-menu/void")).toHaveLength(0);
  await confirmation.getByRole("button", { name: "Keep it" }).click();
  await expect(trigger).toBeFocused();
  expect(api.requestsTo("POST", "/contracts/c-menu/void")).toHaveLength(0);

  await trigger.click();
  await page.getByRole("menuitem", { name: "Void" }).click();
  await confirmation.getByRole("button", { name: "Void contract" }).click();
  await expect(page.getByText("Contract voided.", { exact: true })).toBeVisible();
  expect(api.requestsTo("POST", "/contracts/c-menu/void")).toHaveLength(1);
});
