import { test, expect } from "./support/fixtures";
import { mockServiceTaxonomy, mockVendorSearchItem, mockVendorSearchResponse } from "./support/mock-data";
import type { HandlerArgs } from "./support/api-mock";

test.describe("marketplace search", () => {
  test("shows results returned by /vendors/search", async ({ page, api }) => {
    api.get("/vendors/search", mockVendorSearchResponse());

    await page.goto("marketplace/");

    await expect(page.getByText("Anjali Kapoor")).toBeVisible();
    await expect(page.getByText("Full Day Wedding Photography")).toBeVisible();
    await expect(page.getByText("$2,500")).toBeVisible();
  });

  test("shows the empty state when nothing matches", async ({ page, api }) => {
    api.get("/vendors/search", mockVendorSearchResponse([]));

    await page.goto("marketplace/");

    await expect(page.getByRole("main").getByText(/No vendors match those filters yet/i)).toBeVisible();
  });

  test("a vendor result retains the event when browsing for an open category", async ({ page, api }) => {
    api.get("/vendors/search", mockVendorSearchResponse([mockVendorSearchItem({ service_id: "photo-package" })]));
    await page.goto("marketplace/?service=photography&event=event-1");

    const result = page.getByRole("link", { name: /Full Day Wedding Photography/ });
    await expect(result).toHaveAttribute("href", /service\/?\?id=photo-package&event=event-1$/);
  });

  test("filters the already-loaded results client-side as you type", async ({ page, api }) => {
    // The search box narrows what's already been fetched (see `candidates` in
    // marketplace/page.tsx) rather than triggering a new /vendors/search call —
    // only the category/price/rating filters do that.
    api.get("/vendors/search", mockVendorSearchResponse());

    await page.goto("marketplace/");
    await expect(page.getByText("Anjali Kapoor")).toBeVisible();

    await page.getByRole("searchbox", { name: "Search vendors" }).fill("mehndi");
    await expect(page.getByText("Anjali Kapoor")).not.toBeVisible();

    await page.getByRole("searchbox", { name: "Search vendors" }).fill("Anjali");
    await expect(page.getByText("Anjali Kapoor")).toBeVisible();

    expect(api.requestsTo("GET", "/vendors/search")).toHaveLength(1);
  });

  // Escrow is off (lib/flags ESCROW_ENABLED), so every vendor is paid
  // directly — a per-vendor payment tag said nothing and is gone.
  test("cards carry no payment-track tag, whichever track the vendor is on", async ({
    page,
    api,
  }) => {
    api.get(
      "/vendors/search",
      mockVendorSearchResponse([
        mockVendorSearchItem({ payment_method: "manual" }),
        mockVendorSearchItem({
          vendor_id: "vendor-2",
          first_name: "Rohan",
          last_name: "Mehta",
          service_id: "service-2",
          service_name: "Live Dhol",
          payment_method: "stripe",
        }),
      ]),
    );

    await page.goto("marketplace/");

    await expect(page.getByText("Live Dhol")).toBeVisible();
    await expect(page.getByText("Direct", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Protected", { exact: true })).toHaveCount(0);
  });

  test("category tiles pick a group or a service; More opens the whole taxonomy", async ({ page, api }) => {
    api.get("/taxonomy", mockServiceTaxonomy());
    const asked: (string | null)[] = [];
    api.get("/vendors/search", ({ url }: HandlerArgs) => {
      asked.push(url.searchParams.get("service"));
      return mockVendorSearchResponse();
    });

    await page.goto("marketplace/");
    const tiles = page.getByRole("group", { name: "Browse by category" });
    const photography = tiles.getByRole("button", { name: "Photography" });
    await photography.click();
    await expect(photography).toHaveAttribute("aria-pressed", "true");
    const services = page.getByRole("group", { name: "Photo & Video services" });
    await expect(services.getByRole("button", { name: "All photo & video" })).toHaveAttribute("aria-pressed", "true");
    await services.getByRole("button", { name: "Videographer" }).click();

    // Debounced: quick picks coalesce into one search, for the last one.
    await expect.poll(() => asked.at(-1)).toBe("videography");
    // Still the group's tile: the service is one of its own.
    await expect(photography).toHaveAttribute("aria-pressed", "true");

    // A tile that's a service, not a group.
    await tiles.getByRole("button", { name: "Mehndi" }).click();
    await expect.poll(() => asked.at(-1)).toBe("mehndi_artist");

    // Something with no tile: More opens the picker, and then carries its name.
    await tiles.getByRole("button", { name: "More" }).click();
    const picker = page.getByRole("dialog", { name: "All categories" });
    await picker.getByRole("button", { name: "Dhol player" }).click();
    await expect(picker).toHaveCount(0);
    await expect(tiles.getByRole("button", { name: "Dhol player" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => asked.at(-1)).toBe("dhol");

    // The lit More reopens the picker, which can clear it.
    await tiles.getByRole("button", { name: "Dhol player" }).click();
    await picker.getByRole("button", { name: "Everything" }).click();
    await expect(tiles.getByRole("button", { name: "More" })).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => asked.at(-1)).toBe(null);
  });

  test("?service= presets the filter; an old ?category= link still filters", async ({ page, api }) => {
    api.get("/taxonomy", mockServiceTaxonomy());
    const asked: string[] = [];
    api.get("/vendors/search", ({ url }: HandlerArgs) => {
      asked.push(url.search);
      return mockVendorSearchResponse();
    });

    await page.goto("marketplace/?service=dhol");
    await expect(page.getByRole("group", { name: "Music services" }).getByRole("button", { name: "Dhol player" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect.poll(() => asked.at(-1)).toContain("service=dhol");

    await page.goto("marketplace/?category=music_entertainment&subcategory=dhol");
    await expect.poll(() => asked.at(-1)).toContain("subcategory=dhol");
    expect(asked.at(-1)).not.toContain("service=");
  });

  // The price says what it's per (backend #189): a per-person rate isn't a total.
  test("a card's price says what it is per", async ({ page, api }) => {
    api.get(
      "/vendors/search",
      mockVendorSearchResponse([
        mockVendorSearchItem({ vendor_id: "v1", service_id: "s1", first_name: "Saffron", last_name: "Table", service_name: "Plated dinner", service_price: 62, service_price_unit: "person" }),
        mockVendorSearchItem({ vendor_id: "v2", service_id: "s2", first_name: "Lens", last_name: "Light", service_name: "Wedding day", service_price: 2400, service_price_unit: "event" }),
        mockVendorSearchItem({ vendor_id: "v3", service_id: "s3", first_name: "Old", last_name: "Row", service_name: "No unit sent", service_price: 900 }),
      ]),
    );
    await page.goto("marketplace/");

    await expect(page.getByRole("link", { name: /Plated dinner/ })).toContainText("From $62 per person");
    await expect(page.getByRole("link", { name: /Wedding day/ })).toContainText("$2,400 flat");
    await expect(page.getByRole("link", { name: /Wedding day/ })).not.toContainText("From");
    // A row with no unit (an older backend) keeps the plain starting price.
    const old = page.getByRole("link", { name: /No unit sent/ });
    await expect(old).toContainText("From $900");
    await expect(old).not.toContainText("flat");
  });

  // The event's numbers go to the search, which estimates each row's total and
  // sorts price by it; the card leads with the total and keeps the rate.
  test("filling in the event shows estimated totals and sorts by them", async ({ page, api }) => {
    const asked: URLSearchParams[] = [];
    api.get("/vendors/search", ({ url }: HandlerArgs) => {
      asked.push(url.searchParams);
      const guests = Number(url.searchParams.get("guests")) || null;
      return mockVendorSearchResponse([
        mockVendorSearchItem({ vendor_id: "v1", service_id: "s1", first_name: "Saffron", last_name: "Table", service_name: "Plated dinner", service_price: 38, service_price_unit: "person", estimated_total: guests ? 38 * guests : null }),
        mockVendorSearchItem({ vendor_id: "v2", service_id: "s2", first_name: "Lens", last_name: "Light", service_name: "Wedding day", service_price: 2400, service_price_unit: "event", estimated_total: 2400 }),
      ]);
    });
    await page.goto("marketplace/");

    const dinner = page.getByRole("link", { name: /Plated dinner/ });
    await expect(dinner).toContainText("From $38 per person");

    const quantities = page.getByRole("region", { name: "Your event" });
    await expect(quantities.getByText(/numbers are examples/)).toBeVisible();
    await expect(quantities.getByLabel("Guests")).toHaveValue("");
    await quantities.getByLabel("Guests").fill("200");
    await expect.poll(() => asked.at(-1)?.get("guests")).toBe("200");
    await expect(dinner).toContainText("$7,600 est. total");
    await expect(dinner).toContainText("$38 per person × 200 guests");
    // A flat price is its own total — no estimate line.
    await expect(page.getByRole("link", { name: /Wedding day/ })).toContainText("$2,400 flat");
    await expect(page.getByRole("link", { name: /Wedding day/ })).not.toContainText("est. total");

    await page.getByRole("button", { name: "Filters" }).click();
    const filters = page.getByRole("dialog", { name: "Filters" });
    await filters.getByRole("button", { name: "Lowest total" }).click();
    await expect.poll(() => asked.at(-1)?.get("sort_by")).toBe("price");
    expect(asked.at(-1)?.get("guests")).toBe("200");
    await filters.getByRole("button", { name: /^Show \d+ vendors?$/ }).click();
    await expect(filters).toHaveCount(0);
  });
});
