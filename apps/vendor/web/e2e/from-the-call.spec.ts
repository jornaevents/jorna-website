import { test, expect } from "./support/fixtures";
import { loginAs } from "./support/fixtures";
import { mockVendorDetail } from "./support/mock-data";
import type { ApiMock } from "./support/api-mock";

// "From your calls" (voice calls step 6, backend DECISIONS #64): what the
// chat's calls said, beside the contract, each with the few lines it rests
// on. Use puts one on the contract; Use all takes the agreed ones.

test.use({ viewport: { width: 1440, height: 900 } });

const line = (speaker: "vendor" | "client", at: string, text: string) => ({ speaker, at, text });

function mockEditor(api: ApiMock, findings: unknown) {
  const vendor = mockVendorDetail();
  api.get("/vendors/me", vendor);
  api.get("/services", {
    items: [{ service_id: "svc-1", vendor_id: vendor.vendor_id, name: "Reception set", price: 1400, price_unit: "event", add_ons: [] }],
    total: 1, limit: 100, offset: 0,
  });
  api.get("/contract-templates", { items: [], total: 0 });
  api.get("/conversations/c1/messages", { items: [], total: 0, limit: 100, offset: 0 });
  api.get("/calls/incoming", { calls: [] });
  api.get("/conversations/c1/call-findings", findings);
}

test.describe("from your calls", () => {
  test("shows what the calls said, and Use all takes only the agreed details", async ({ page, api }) => {
    await loginAs(page, api);
    mockEditor(api, {
      findings: [
        {
          finding_id: "f1", field: "guests", value: "180", ref_id: null, status: "agreed", said_by: "both",
          lines: [line("client", "0:04", "We're about 180 now."), line("vendor", "0:09", "180 is fine.")],
        },
        {
          finding_id: "f2", field: "location", value: "The Marigold, Edison NJ", ref_id: null, status: "agreed", said_by: "client",
          lines: [line("client", "0:20", "It's at The Marigold in Edison.")],
        },
        {
          finding_id: "f3", field: "price", value: "1800/event", ref_id: "svc-1", status: "proposed_by_vendor", said_by: "vendor",
          lines: [line("vendor", "0:31", "For the reception set I can do $1,800.")],
        },
        {
          finding_id: "f4", field: "guests", value: "250", ref_id: null, status: "turned_down", said_by: "client",
          lines: [line("client", "0:02", "Maybe 250?")],
        },
      ],
      open_questions: ["Whether the dhol needs a separate sound setup"],
      pending: false,
    });

    await page.goto("contracts/new/?conversation=c1&scratch=1");

    const list = page.getByRole("list", { name: "From your calls" });
    await expect(page.getByText("From your calls · 4 details")).toBeVisible();
    await expect(list.getByText("“For the reception set I can do $1,800.”")).toBeVisible();
    await expect(list.getByText("You offered")).toBeVisible();
    await expect(page.getByText("Whether the dhol needs a separate sound setup")).toBeVisible();
    // A turned-down value is shown, never offered.
    await expect(list.getByRole("button", { name: "Use 250 guests" })).toHaveCount(0);

    await page.getByRole("button", { name: "Use all agreed (2)" }).click();
    await expect(page.getByLabel("Guest count (optional)")).toHaveValue("180");
    await expect(list.getByRole("button", { name: "Use 180 guests" })).toHaveText("Used");
    // Only offered, so Use all left it; and with no package on this contract
    // yet there's no line to price, so it has no Use of its own either.
    await expect(list.getByRole("button", { name: "Use $1,800 per event" })).toHaveCount(0);

    await expect.poll(() =>
      api.requestsTo("POST", "/usage-events").map((r) => r.body).filter((b) => (b as { name: string }).name === "call_finding_used"),
    ).toEqual([
      { name: "call_finding_used", props: { field: "guests", how: "all" } },
      { name: "call_finding_used", props: { field: "location", how: "all" } },
    ]);
  });

  test("Use puts a request on the Special requests section, one line each", async ({ page, api }) => {
    await loginAs(page, api);
    mockEditor(api, {
      findings: [
        {
          finding_id: "r1", field: "special_request", value: "Five tiers, pink and white", ref_id: null, status: "agreed", said_by: "client",
          lines: [line("client", "0:36", "My wedding cake needs to be five tiers.")],
        },
        {
          finding_id: "r2", field: "special_request", value: "Statue of the couple on top", ref_id: null, status: "proposed_by_client", said_by: "client",
          lines: [line("client", "1:00", "There has to be a giant statue of me and my husband on the top.")],
        },
      ],
      open_questions: [],
      pending: false,
    });

    await page.goto("contracts/new/?conversation=c1&scratch=1");

    const list = page.getByRole("list", { name: "From your calls" });
    await list.getByRole("button", { name: "Use Five tiers, pink and white" }).click();
    await list.getByRole("button", { name: "Use Statue of the couple on top" }).click();
    // One section, both requests on it.
    await expect(page.getByLabel("Section text").filter({ hasText: "Statue" })).toHaveCount(1);
    await expect(page.getByLabel("Section text").filter({ hasText: "Five tiers" })).toHaveValue(
      "Five tiers, pink and white\nStatue of the couple on top",
    );
  });

  test("says when a call is still being transcribed, and shows nothing without calls", async ({ page, api }) => {
    await loginAs(page, api);
    mockEditor(api, { findings: [], open_questions: [], pending: true });
    await page.goto("contracts/new/?conversation=c1&scratch=1");
    await expect(page.getByText("A call is still being transcribed.", { exact: false })).toBeVisible();
  });
});
