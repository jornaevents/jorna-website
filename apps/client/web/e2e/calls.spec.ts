import { test, expect, loginAs } from "./support/fixtures";
import { mockVendorDetail } from "./support/mock-data";
import type { ApiMock } from "./support/api-mock";

// Audio calls in a vendor–client chat (backend DECISIONS #62): the Call
// button, the recording question, ringing out and in, and the call's card in
// the thread. The audio itself (browser to browser) isn't exercised here: the
// mock backend has no socket to carry the connection setup.

const now = new Date().toISOString();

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
  has_inquiry: true,
  last_message: null,
  created_at: now,
};

function call(id: string, over: Record<string, unknown> = {}) {
  return {
    call_id: id,
    conversation_id: "c1",
    caller_user_id: "user-1",
    callee_user_id: "vendor-user",
    status: "ringing",
    recording: false,
    message_id: null,
    created_at: now,
    answered_at: null,
    ended_at: null,
    duration_seconds: null,
    ...over,
  };
}

function mockChat(api: ApiMock, thread: Record<string, unknown>, messages: unknown[] = []) {
  api.error("GET", "/vendors/me", 404, "Not a vendor");
  api.get("/conversations/unread-count", { unread_count: 0 });
  api.get("/conversations", [thread]);
  api.get("/conversations/c1", thread);
  api.get("/conversations/c1/messages", { items: messages, total: messages.length, limit: 100, offset: 0 });
  api.get("/events", []);
  api.get("/bundles", []);
  api.get("/vendors/vendor-1", mockVendorDetail({ business_name: "Lens and Light Studio" }));
}

// A silent stand-in for the microphone: the tests are about the screens and
// the requests, not the audio, and a real device prompt would hang headless.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const silent = () => {
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      const osc = ctx.createOscillator();
      osc.connect(dest);
      osc.start();
      return dest.stream;
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => silent() },
    });
  });
});

test.describe("calls", () => {
  test("there's no Call button until the client has sent the inquiry", async ({ page, api }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, api);
    api.get("/calls/incoming", { calls: [] });
    mockChat(api, { ...THREAD, has_inquiry: false });
    await page.goto("messages/?c=c1");
    await expect(page.getByRole("heading", { name: "Lens and Light Studio" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Call", exact: true })).toHaveCount(0);
  });

  test("calling asks about recording first, then rings until the vendor answers or declines", async ({ page, api }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, api);
    api.get("/calls/incoming", { calls: [] });
    mockChat(api, THREAD);
    api.post("/conversations/c1/calls", { call: call("k1"), ice_servers: [], message: null });
    let status = "ringing";
    api.get("/calls/k1", () => call("k1", { status }));

    await page.goto("messages/?c=c1");
    await page.getByRole("button", { name: "Call", exact: true }).click();
    const ask = page.getByRole("dialog", { name: "Record this call?" });
    await expect(ask).toContainText("Neither of you will see the transcript");
    await ask.getByRole("button", { name: "Agree and call" }).click();

    const bar = page.getByRole("region", { name: "Call" });
    await expect(bar.getByRole("status")).toHaveText("Calling…", { timeout: 10_000 });
    expect(api.requestsTo("POST", "/conversations/c1/calls")[0].body).toEqual({ consent: true });
    // One call at a time.
    await expect(page.getByRole("button", { name: "On a call" })).toBeDisabled();

    status = "declined";
    await expect(bar.getByRole("status")).toHaveText("Lens and Light Studio declined", { timeout: 10_000 });
    await expect(bar).toBeHidden({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: "Call", exact: true })).toBeEnabled();
  });

  test("calling without recording says so to the backend", async ({ page, api }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, api);
    api.get("/calls/incoming", { calls: [] });
    mockChat(api, THREAD);
    api.post("/conversations/c1/calls", { call: call("k3"), ice_servers: [], message: null });
    api.get("/calls/k3", call("k3"));
    api.post("/calls/k3/end", { call: call("k3", { status: "missed" }) });

    await page.goto("messages/?c=c1");
    await page.getByRole("button", { name: "Call", exact: true }).click();
    await page.getByRole("button", { name: "Call without recording" }).click();
    await expect(page.getByRole("region", { name: "Call" }).getByRole("status")).toHaveText("Calling…", { timeout: 10_000 });
    expect(api.requestsTo("POST", "/conversations/c1/calls")[0].body).toEqual({ consent: false });

    // Hanging up while it rings.
    await page.getByRole("button", { name: "Hang up" }).click();
    await expect(page.getByRole("region", { name: "Call" })).toBeHidden();
    expect(api.requestsTo("POST", "/calls/k3/end")).toHaveLength(1);
  });

  test("a call this window isn't in can be ended before calling again", async ({ page, api }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, api);
    api.get("/calls/incoming", { calls: [] });
    mockChat(api, THREAD);
    // Answered elsewhere and never connected: the chat still shows it in progress.
    let stuck: ReturnType<typeof call> | null = call("k9", { status: "live", answered_at: now });
    api.get("/conversations/c1/calls/active", () => ({ call: stuck }));
    api.post("/calls/k9/end", () => {
      stuck = null;
      return { call: call("k9", { status: "ended" }) };
    });

    await page.goto("messages/?c=c1");
    await page.getByRole("button", { name: "Call", exact: true }).click();
    const occupied = page.getByRole("dialog", { name: "There's already a call in this chat" });
    await expect(occupied).toBeVisible({ timeout: 10_000 });
    await occupied.getByRole("button", { name: "End that call" }).click();
    expect(api.requestsTo("POST", "/calls/k9/end")).toHaveLength(1);
    // Then on to calling as usual.
    await expect(page.getByRole("dialog", { name: "Record this call?" })).toBeVisible();
  });

  test("a call rings on any page, and answering asks about recording too", async ({ page, api }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, api);
    mockChat(api, THREAD);
    const incoming = call("k2", { caller_user_id: "vendor-user", callee_user_id: "user-1", caller_name: "Lens and Light Studio" });
    let ringing = true;
    api.get("/calls/incoming", () => ({ calls: ringing ? [incoming] : [] }));
    api.get("/calls/k2", () => incoming);
    api.post("/calls/k2/answer", () => {
      ringing = false;
      return { call: { ...incoming, status: "live", answered_at: now }, ice_servers: [] };
    });
    api.post("/calls/k2/end", { call: { ...incoming, status: "ended" } });

    // Not on the chat: the bookings page.
    await page.goto("bundles/");
    const banner = page.getByRole("alertdialog", { name: "Incoming call" });
    await expect(banner).toContainText("Lens and Light Studio is calling", { timeout: 10_000 });
    await banner.getByRole("button", { name: "Answer" }).click();
    await page.getByRole("dialog", { name: "Record this call?" }).getByRole("button", { name: "Answer without recording" }).click();

    const bar = page.getByRole("region", { name: "Call" });
    await expect(bar.getByRole("status")).toHaveText("Connecting…", { timeout: 10_000 });
    expect(api.requestsTo("POST", "/calls/k2/answer")[0].body).toEqual({ consent: false });
    await bar.getByRole("button", { name: "Mute" }).click();
    await expect(bar.getByRole("button", { name: "Unmute" })).toHaveAttribute("aria-pressed", "true");
    await bar.getByRole("button", { name: "Hang up" }).click();
    await expect(bar).toBeHidden();
    expect(api.requestsTo("POST", "/calls/k2/end")).toHaveLength(1);
  });

  test("declining an incoming call tells the backend", async ({ page, api }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, api);
    mockChat(api, THREAD);
    const incoming = call("k4", { caller_user_id: "vendor-user", callee_user_id: "user-1", caller_name: "Lens and Light Studio" });
    let ringing = true;
    api.get("/calls/incoming", () => ({ calls: ringing ? [incoming] : [] }));
    api.post("/calls/k4/decline", () => {
      ringing = false;
      return { call: { ...incoming, status: "declined" } };
    });

    await page.goto("bundles/");
    await page.getByRole("alertdialog", { name: "Incoming call" }).getByRole("button", { name: "Decline" }).click();
    await expect(page.getByRole("alertdialog", { name: "Incoming call" })).toBeHidden();
    expect(api.requestsTo("POST", "/calls/k4/decline")).toHaveLength(1);
  });

  test("a call shows in the thread as a card", async ({ page, api }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAs(page, api);
    api.get("/calls/incoming", { calls: [] });
    mockChat(api, THREAD, [
      {
        message_id: "m1", conversation_id: "c1", sender_id: "vendor-user", sender_name: "Lens and Light Studio",
        content: "Missed call", created_at: now, kind: "call", meta: { call_id: "k9", status: "missed" },
      },
    ]);
    await page.goto("messages/?c=c1");
    await expect(page.getByText("Missed call")).toBeVisible();
  });
});
