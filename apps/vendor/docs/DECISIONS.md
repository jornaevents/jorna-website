# Architectural Decisions

Lightweight log of decisions discovered in the code and existing docs (commit
history, code comments, `DEPLOY.md`, `README.md`). Not all of these are
formal ADRs — some are conventions inferred from consistent code comments.
Where the rationale isn't evidenced anywhere, that's stated explicitly rather
than guessed.

## Decision: Cloudflare Pages instead of Workers Static Assets

### Context
The site was originally deployed as a Cloudflare Worker using Static Assets.

### Decision
Migrated to a Cloudflare Pages project (`jorna-vendor`) serving `public/`.
The old Worker (`misty-water-0dbb`) has been deleted.

### Consequences
Deploy tooling (`scripts/deploy.mjs`, `npm run deploy`) targets `wrangler
pages deploy`, not `wrangler deploy`. `wrangler.jsonc` config is now minimal
(`pages_build_output_dir`).

**Why:** Workers Static Assets' many-file asset serving intermittently
dropped every `/app` route (the marketing page kept working, the app 404'd)
even after a deploy reported success. Documented in `DEPLOY.md` and
`wrangler.jsonc` comments.

---

## Decision: self-verifying deploy script

### Context
`wrangler`'s incremental asset upload has, in practice, silently dropped
files while still printing a "Deployed" success line — leaving production
partially broken with no error signal.

### Decision
`npm run deploy` (→ `scripts/deploy.mjs`) builds once, deploys, then actually
fetches every route on the live domain and re-deploys until all routes serve
200 across three consecutive sweeps. `npm run deploy:once` remains available
as the unverified single-shot for when that's specifically wanted.

### Consequences
A bare `wrangler deploy`/`wrangler pages deploy` should not be used for
routine deploys — it skips this verification. See `docs/MODULE_MAP.md`
"Build & deploy tooling."

---

## Decision: web app is a fully client-rendered static export, not SSR

### Context
The web app (`web/`) needs to call an external FastAPI backend for all data;
there is no backend logic that needs to run in this repo.

### Decision
Next.js is configured with `output: "export"` and `basePath: "/app"`
(`web/next.config.ts`). Every page is a client component; the export is
static HTML/JS served by Cloudflare Pages alongside the marketing page — no
Next.js server runs anywhere.

### Consequences
- No server components with real server-side data fetching are possible;
  data fetching happens in the browser via `web/src/lib/jorna.ts`.
- Served HTML for `/app/*` routes carries no UI copy (it's behind
  `<Suspense>`) — don't try to verify content by grepping fetched HTML; see
  `DEPLOY.md`.
- Deploying requires copying the export into `public/app/` first
  (`web/scripts/export-to-public.mjs`), which is why `public/app/` is
  generated + gitignored rather than committed.

---

## Decision: the site root permanently serves the app's Home route; the legacy static page is retired

### Context
Originally, `public/index.html` was a hand-written marketing page served at
`/`, separate from the Next app under `/app`.

### Decision
As of commit `58ce333` (2026-07-31), `public/_redirects` rewrites `/` to
`/app/` (HTTP 200 rewrite, not a redirect), which renders
`web/src/app/page.tsx` → the app's own `home/page.tsx`. `public/index.html`
itself was deleted in that same commit — confirmed as of 2026-08-22 it is
not on disk and not in `git ls-files`, and this is a permanent decision, not
an interim state: the app's Home page is the site's front door going
forward, with no plan to restore the standalone file.

### Consequences
`README.md` and `docs/ARCHITECTURE.md`/`docs/MODULE_MAP.md` were corrected
(2026-08-22) to stop describing `public/index.html` as present-but-
unreachable — several revisions after the file was actually deleted had
still described it that way, which is itself a caution: re-verify this kind
of claim against `git ls-files`/`ls public/`, not just against the last doc
that mentioned it. The "design tokens duplicated by hand" tradeoff described
elsewhere in this file no longer applies for the marketing page specifically
— `web/src/app/globals.css` is now the only place brand tokens live.
`public/help/index.html` is the one remaining hand-written, no-build-step
static file. See "Root routing" in `docs/ARCHITECTURE.md`.

---

## Decision: two auth paths — direct password auth vs. Supabase-mediated OAuth

### Context
The product needs both simple email/password accounts and "Sign in with
Google."

### Decision
Password auth talks directly to the backend, which issues Jorna's own JWTs.
Google OAuth is handled by Supabase purely as an identity provider; the
resulting Supabase token is exchanged for a Jorna session
(`adoptSession`/`/auth/callback`). Supabase never becomes the source of
truth for sessions.

### Consequences
Two different token systems exist in the codebase (Supabase's and Jorna's)
but only Jorna's is used past the callback step. See `docs/API.md`.

---

## Decision: centralized "what's outstanding" task rules

### Context
Multiple surfaces (client dashboard, vendor dashboard, the tab-bar attention
badge) need to agree on what a user still needs to do. An early version had
a task kind ("vendor-reply") that wasn't actually actionable, which made a
"6 things need you" list contain things the user couldn't act on.

### Decision
`web/src/lib/planning.ts` (client) and `web/src/lib/vendorPlan.ts` (vendor)
are the single source of truth for task/attention rules. `lib/attention.ts`
(the badge) and the dashboard pages both read from these rather than
re-deriving their own logic. Every rule is written to mirror an actual
backend guard.

### Consequences
Changing what counts as "needs attention" means changing these two files —
adding parallel logic elsewhere will cause the badge and the dashboard to
disagree, which is the exact bug this convention exists to prevent.

---

## Decision (superseded 2026-08-22): marketing design tokens duplicated rather than shared

### Context
The marketing page (`public/index.html`) was deliberately kept as a
build-step-free static file, but the app (`web/`) uses Tailwind v4 and needed
the same palette.

### Decision
The same color/font tokens were defined twice: inline in `public/index.html`
and as Tailwind `@theme` variables in `web/src/app/globals.css`, kept in sync
by hand rather than by a shared source file.

### Consequences
**Superseded**: `public/index.html` was deleted in commit `58ce333`
(2026-07-31; see the root-routing decision above) and the app's Home page is
now the permanent site root. `web/src/app/globals.css` is the sole source of
brand tokens — there is nothing left to hand-sync. `DESIGN_BRIEF.md` still
lists the full token set as a readable reference; verify against
`globals.css` if a color looks off, same as before.

---

## Decision: Figma Make exports are not committed

### Context
Some UI (e.g. the marketing Home screen, the vendor dashboard) was designed
via Figma Make, which exports a full standalone Vite app (`*.make` files,
~1.4 MB each, containing a git repo in packfiles).

### Decision
`*.make` files are gitignored. What matters from them is ported by hand into
`web/src/app` / `web/src/components`; the raw exports are kept locally only,
to be unzipped and re-read as needed.

### Consequences
There's no in-repo record of the original Figma Make output — only the
ported result and whatever the `.make` file holder still has on disk. If you
need to re-derive a screen from a Make export, check with whoever has the
local file; it will not be in `git log`.

---

## Decision: Escrow disabled for the MVP via an ESCROW_ENABLED flag

### Context
The MVP cuts Jorna down to a leaner product: vendors get paid off-platform
via a Venmo handle and/or Zelle contact on their profile, not through Stripe
checkout/escrow. The manual Venmo/Zelle track already existed in the backend
and this repo as an opt-in alternative to Stripe (`payment_method: "stripe" |
"manual"` on `VendorDetail`/bookings), so this wasn't new payment
infrastructure — it was making that existing alternative the only one shown,
without ripping out the Stripe code paths in case escrow comes back later.

### Decision
`web/src/lib/flags.ts` exports `ESCROW_ENABLED` (from
`NEXT_PUBLIC_ESCROW_ENABLED`, defaults `true`), mirroring the backend's flag
of the same name (`Desiconnect/server/app/config.py`). With it `false`:

- `VendorPaymentFields` (`components/VendorProfileFields.tsx`) renders only
  the Venmo/Zelle inputs — no Stripe/manual radio choice.
- The Stripe-onboarding banner on `/vendor` and the Stripe readiness gate/CTA
  on `/my-earnings` don't render; `getStripeStatus()` isn't even fetched
  (`/my-earnings`, `/my-dashboard`), so `vendorTasks()` never emits a
  `"stripe"` task (it already treats a `null` status as "nothing to check").
  `/my-earnings` gained a standing "Payment details" card using the shared
  `VendorPaymentFields` component instead of its own duplicate Venmo/Zelle
  form — consolidating what used to be two separate implementations of the
  same fields (this page and `/vendor-profile`).
- `/vendor-onboarding`'s "reach" step (step 2 of 3) also collects Venmo/Zelle
  and won't advance without at least one — there was previously no point in
  the wizard that asked for payment info at all, since Stripe onboarding
  happened later, out-of-band, on `/my-earnings`.

Nothing was deleted: the Stripe checkout branch in `/bundle`, the Connect
onboarding pages (`/vendor/stripe-onboard/*`), `/payment-complete`,
`/card-saved` are all left as unreachable dead routes/branches once the
backend's own flag forces every booking's `payment_method` to `"manual"` —
see the backend's `docs/DECISIONS.md` #12 for that half of the mechanism.

### Consequences
Flipping `NEXT_PUBLIC_ESCROW_ENABLED` back to `true` (the default) and
rebuilding restores the Stripe UI exactly as it was — no code revert needed.
A vendor row saved while the flag was off always has `payment_method:
"manual"` with at least one contact method; nothing here retroactively edits
a vendor who already had `payment_method: "stripe"` on file, since the
backend's booking-time override is what actually keeps new bookings off
Stripe regardless of what a vendor's profile still says.

**Update (2026-09-23):** the escrow wording that was still visible with the
flag off is gone too. In-app money UI is gated on the same flag (so flipping
it back restores it): `/my-earnings` and `/my-dashboard`'s Money section
show Paid directly / Awaiting your confirmation / Upcoming instead of Paid
out / Held in escrow / disputes / refunds / the platform-fee note, via new
`paidDirectly*`/`awaitingConfirmation*` fields on `vendorMoney()`. Marketing
copy (Home, How it works, For clients, For vendors, page descriptions) was
rewritten outright rather than flagged, to describe what's true today: terms
agreed in a signed contract, the client paying the vendor directly by
Venmo/Zelle, and each payment recorded on the booking. It makes no claim of
Jorna holding or protecting money, so re-enabling escrow would mean
rewriting that copy again, not just flipping the flag. Left as-is: text only
reachable with escrow money on file (`/payment-complete`, `/profile`'s
delete-account guard, `/my-bookings`' Stripe release step).

---

## Decision: persistent vendor sidebar, replacing the shared header nav for most seller pages

### Context
The vendor side of the app (pipeline, bookings, contracts, listing) used to
share `SiteHeader`'s top nav and `VendorNav`'s phone pill-strip with the
client-facing marketing/marketplace pages — the same chrome for two very
different products. `my-dashboard/page.tsx` had an explicit note from its own
2026-07-27 port explaining why a left sidebar from that Figma design was
*not* carried over: "the app has a header nav and a phone tab bar already,
and a third shell would make the vendor side feel like a different product."

A second Figma Make prototype ("sprint-center", 2026-09-22) made the case the
other way: a persistent sidebar (Dashboard/Bookings/Contracts/Clients/
Settings) that makes the vendor dashboard the app's primary surface for a
vendor, not one destination in a nav shared with the marketing site.

### Decision
Reversed the 2026-07-27 call. `VendorSidebar` (`web/src/components/
VendorSidebar.tsx`) now wraps five vendor routes via a route group
(`web/src/app/(vendor)/layout.tsx`): `/my-dashboard`, `/my-bookings`,
`/contracts/new`, `/clients` (new), `/vendor-profile`. `ChromeGate`
(`web/src/components/ChromeGate.tsx`) hides `SiteHeader`/`SiteFooter` on
those routes by pathname — the one conditional-chrome check in the app.
`/my-pipeline` (the kanban board + Leads/Clients tabs) was folded into
`/my-dashboard`; Clients was promoted to its own route; Leads stayed a
`?view=leads` tab on Dashboard (no sidebar slot for it in the new design).
`/my-calendar` and `/my-earnings` are **not** in the sidebar (only 5 items in
the design) and keep using the old header nav + `VendorNav`.

The marketing Home page at `/` is unchanged — this is a rebuild of the
signed-in vendor experience, not a reversal of the separate "root is the
marketing Home" decision above.

The sidebar also introduces the app's first manual light/dark toggle
(`web/src/lib/theme.ts`) — `globals.css`'s `data-theme` mechanism existed
already but nothing before this ever set it; the app only ever followed
`prefers-color-scheme`.

### Consequences
A vendor now has two different navigation chromes depending on which page
they're on (sidebar on the five shell routes, shared header everywhere else,
including Calendar/Earnings and any client-facing page they visit). This is
a deliberate, disclosed tradeoff, not an oversight — moving Calendar/Earnings
into the sidebar too, or giving the whole app one nav system, is future work
if the sidebar's scope grows past its initial five destinations.

**Update (2026-09-23):** that future work happened. Calendar and Earnings
moved into the `(vendor)/` route group, and Messages got a sidebar item —
eight destinations in all — so a vendor no longer drops out of the sidebar
to reach any seller page. Messages is shared with clients and can't join the
route group, so it gets the sidebar only when the viewer is a vendor
(`ChromeGate`'s `useVendorShell`, `VendorShellIfVendor`); while the role is
still loading, that page shows a placeholder rather than rendering bare and
remounting inside the sidebar a moment later. `VendorNav` (the phone
pill-strip those two pages used) was deleted. On phones the sidebar's items
are now one sideways-scrolling row, with the current one scrolled into view,
instead of a vertical stack eight rows tall. A vendor still sees the shared
header on client-facing pages they visit (a public listing, `/browse`).

---

## Decision: Home trimmed to a landing page; How it works / For clients / For vendors split into their own pages

### Context
Home was one long scroll: hero, a 3-step "How it works" section, an
illustrative bundle showcase, a live vendor showcase, a "For vendors" pitch
card, an escrow/trust section, an FAQ, and a closing CTA. SiteHeader's
signed-out nav linked into two of these as `#how`/`#vendors` anchors. There
was no dedicated "for clients" case being made anywhere — most of Home was
already client-facing content, but nothing stated the trust/escrow pitch on
its own terms the way the vendor card made the vendor case.

### Decision
Three real pages now exist: `/how-it-works` (the 3-step explanation plus the
bundle example and celebration picker that make it concrete), `/for-clients`
(new — the escrow/trust content, given its own page rather than a mid-scroll
section), and `/for-vendors` (the existing pitch card, given room to be a
full page). Home is trimmed to: hero, the live vendor showcase (real data,
kept as Home's proof), a "learn more" section of three cards linking to the
pages above, the FAQ, and the closing CTA. SiteHeader's signed-out nav
(`SiteHeader.tsx`) links to the three real pages instead of `#how`/`#vendors`
anchors, and gained a fourth link ("For clients") it didn't have before.
Shared bits (`Eyebrow`, the marketing icon set) moved to
`components/marketing/` since four pages now use them instead of one.

### Consequences
No redirects were added for the old `/home#how`/`/home#vendors` anchors —
they were never separately indexable URLs, only in-page scroll targets, and
the only place that linked to them (`SiteHeader`) was updated in the same
change. A stray bookmark to `/home#how` still loads Home fine; it just lands
at the top instead of scrolling down, since that `id` no longer exists.

---

## Decision: "Browse vendors" moved out of the signed-out header; fixed 18 links pointing at a route that doesn't exist

### Context
"Browse vendors" was in `SiteHeader`'s signed-out nav, linking to
`/marketplace` — which has no page (`web/src/app/marketplace/` doesn't
exist; only `browse/` does) and no redirect in `public/_redirects` either.
Confirmed 404 in production. All 18 places in the app that linked to
`/marketplace` (Home's hero/showcase/closing-CTA, `/for-clients`,
`/how-it-works`, `/messages`, `/activity`, `/profile`, `/service`,
`/payment-complete`, `/vendor`, plus three `match` arrays in `nav.tsx`) had
the same bug — every "Browse vendors" button in the app was dead.

### Decision
Two changes: (1) every `href="/marketplace"` became `href="/browse"`, and
the `nav.tsx` `match` arrays were cleaned up to reference `/browse` only,
not both; (2) "Browse vendors" no longer shows in `SiteHeader`'s signed-out
nav at all — the marketplace is for someone already planning a celebration,
not a general storefront advertised to a visitor who hasn't signed up. It's
now a `NO_VENDOR_TABS` entry instead (`nav.tsx`), so a signed-in client sees
it in their persistent nav; a signed-out visitor sees Home's three
"learn more" pages instead.

### Consequences
None of Home's own in-page "Browse vendors" buttons (hero, vendor showcase,
closing CTA) were removed — only the persistent header tab. A signed-out
visitor can still reach `/browse` by clicking any of those, just not from
the header on every page.

---

## Decision: Client-app links leave for book.jornaevents.com; contract Phase 0 fixes (2026-09-23)

### Context
An audit of the package → contract → booking flows found that every client
route this repo still linked to — `/book`, `/plan`, `/bundle`, `/bundles` —
was deleted when this repo was forked into the vendor app, so a customer's
"Book this" on jornaevents.com 404'd. The client app lives in the
`jorna-website` repo at book.jornaevents.com. The same audit found contract
bugs: a per-person package's rate was pre-filled as the whole contract's
total, an unsigned contract held its date forever with no way to void it,
a vendor couldn't say who a contract was for, and a lead's "Set up booking"
opened a blank form without converting the lead.

### Decision
- `lib/clientApp.ts`'s `clientAppUrl()` builds absolute links into the client
  app (`NEXT_PUBLIC_CLIENT_APP_URL`, default `https://book.jornaevents.com`);
  every client-route link uses it. The product decision (user, 2026-09-23)
  was to send customers there rather than remove booking from this site.
- `/contracts/new` takes optional client name/email/phone, venue and an end
  date; a per-unit package asks "how many" and totals rate × quantity; the
  cancellation window is entered in days (stored in hours, as before, and
  the same on `/vendor-profile`'s defaults). `?lead=<id>` pre-fills from a
  lead and submits via `convertLead`.
- `/contracts` can **Void** an unsigned contract (backend
  `POST /contracts/{id}/void`), and `/booking-link` shows a voided link as
  withdrawn. `contractStatus` dropped `awaiting_details`: it was inferred
  from a missing `guest_name`, which the vendor can now fill in themselves.

Later phases (tentative holds on send, line items/add-ons, payment
schedules, account-synced templates, e-sign audit trail, marketplace
requests becoming proposals) are planned, not built — decisions for them
were recorded with the user on 2026-09-23.

---

## Decision: Package details, status and add-ons (Phase 1, 2026-09-25)

Backend 0063 (Desiconnect DECISIONS #14) gave packages a status
(active / hidden "Private" / archived), hours included, a "what's included"
list, priced add-ons, and optional per-package deposit / cancellation /
overtime terms; years of experience moved to the vendor.

- `ServicesManager` no longer defaults the price unit: the vendor picks
  "Flat price" or "Per …" before a price field appears. The old per-hour
  default was chosen as the safer mistake, but it let a flat price be
  listed as hourly without the vendor noticing.
- It reads the owner's list via `listMyServices` (hidden + archived
  included); the public `listServices` only ever returns active packages.
  Archived packages sit in a collapsed section with "Restore as private".
- Deleting a booked package archives it (backend behaviour), and the UI
  says so.
- "Years in business" is asked once in `VendorIdentityFields` (onboarding
  and Profile), not on every package.
- `/contracts/new` hides archived packages, marks private ones, and applies
  a package's own terms over the vendor defaults when it's picked.
- `/service` shows hours included, inclusions and add-ons to clients.
- Add-ons are shown to clients and stored, but not yet priced into a
  contract — that's Phase 2's line items.

---

## Decision: Vendor app sign-in lands vendors-to-be in onboarding (2026-10-01)

Signing in on the vendor app with an account that has no vendor profile used
to land on the client home (`/home`) — a rule from when one app served both
sides. On jornaevents.com that read as "sign-in took me to the client view",
and it was all a Google sign-in on staging (separate database, no vendor
profile) could ever show.

- `defaultLanding` (lib/role.ts): a vendor goes to the dashboard, anyone
  else to `/vendor-onboarding`. A failed vendor check (network, 5xx) is
  retried once and never cached, and lands on the dashboard, which shows
  "Try again" instead of treating the failure as "not a vendor".
- Sign-up here is always a vendor sign-up: the Host/Vendor picker is gone,
  and a "Planning a celebration?" link (plus the marketing pages' client
  "Get started" buttons) goes to book.jornaevents.com.
- `/auth/callback` puts a 20s limit on each step and offers "Try again", so
  a stalled request can't leave "Finishing sign-in…" up forever; the
  Supabase session is dropped locally rather than with a network call.
- `logout(to)` does a full page load to a plain `/login` (or `to`), so a
  page's own "signed out → /login?next=<this page>" redirect can't send the
  next person to sign in to the previous person's page.
- Onboarding: choosing a category in the dropdown selects it, and a blank
  travel radius is left out of the update instead of sent as null (which
  the backend rejects).

---

## Decision: Vendor redesign, step 0 — the shell (2026-10-01)

The vendor app is being rebuilt page by page from the Figma Make "Wedding
Vendor Dashboard" design (plan: the "Vendor Dashboard Redesign Plan" doc,
2026-10-01). Step 0 changes the frame every page sits in:

- The palette and fonts (DM Sans, Manrope) are scoped to `.vendor-shell`
  (`app/vendor-shell.css`) instead of edited into the shared `globals.css`,
  which the client app and this app's marketing/signing pages also use.
  The design is light only; dark keeps the existing dark palette.
- Sidebar: Overview, Bookings, Contracts, Calendar, Leads, Vendor Profile,
  Messages, Earnings; Settings, the profile card and Sign out in the footer.
  Below `lg` it's a top bar and a full-screen menu rather than the design's
  bottom tab bar, which can't fit nine destinations legibly. Badges: Leads
  (lib/attention's count until step 2 gives leads their own rules) and
  Messages (unread).
- Clients is dropped (no per-client history in v1): `/clients` 301s to
  `/leads`, which for now hosts the leads list that was the dashboard's
  `?view=leads` tab. Overview keeps the `/my-dashboard` URL until its rebuild.
- Settings collects what a vendor sets once: account, Venmo/Zelle (moved off
  Vendor Profile), tentative-hold length (`contract_hold_days`, previously
  only overridable per contract), Google Calendar, notifications, theme. The
  theme toggle left the sidebar, and a stored theme is now applied before
  first paint (`lib/themeBoot.ts`) — before, a reload dropped it.

---

## Decision: Vendor redesign, step 1 — Overview replaces the dashboard (2026-10-01)

`/my-dashboard` became `/overview` (301, query string kept), built from the
Figma design: a greeting, the next event (stepping through what's coming,
with the mini calendar following it), open leads and how many need a reply,
bookings by tab with deposits owed and money received this month, and the
latest messages. It's a summary only — every action the old dashboard
offered (answering requests, offers, check-in, confirming payments) is on
Bookings, which rows link to.

- The numbers are reducers in `lib/vendorPlan.ts` (`bookingTab`,
  `leadSummary`, `depositsOwedCents`, `receivedThisMonthCents`,
  `upcomingBookings`), with unit tests. `bookingTab` (Deposit due /
  Confirmed / Over) is what the Bookings page will use in step 3.
- "+N this week" and "oldest waited" from the plan aren't shown: bookings
  have no creation timestamp in the backend. That arrives with step 2's
  leads backend work.
- "Received this month" counts installments (and, for older contracts,
  deposits) by confirmation date; a balance confirmed on a contract with no
  payment schedule has no date in the payload and isn't counted.
- `dark:` utilities now follow `data-theme` (shared `globals.css`
  `@custom-variant`), so the Settings theme choice applies to them too.

---

## Decision: Vendor redesign, step 2 — Leads from one pipeline (2026-10-01)

Leads is drawn from the backend's `GET /leads/pipeline` (backend DECISIONS
#20), which decides each item's stage — Inquiry until the contract link is
sent, Negotiation until it's signed — and whether it needs the vendor and
why. The page doesn't re-derive any of it, so web and iOS can't disagree.

- A lead opens in a drawer with that stage's actions: a request → Create
  contract (`/contracts/new?request=`) or Decline; a lead → Create contract,
  Mark as contacted, Not going ahead; a draft → Edit, Send by email, Copy
  link; sent/viewed/expired → View, Copy link, Resend, Edit, Void; a
  counter-offer → the negotiation panel. Archive/Unarchive on everything.
- **Copying a draft's link sends it** (the existing send endpoint, no
  email), so it becomes a Negotiation and the date is held — the plan's
  rule. Copying an already-sent link doesn't resend.
- "New lead" opens the contract editor. The old informal lead form
  (`LeadsPanel`) is gone; informal leads now come from marketplace requests
  and "Add to leads" on a Messages thread. Existing ones still show.
- Overview's lead card and the sidebar's Leads badge read the same
  pipeline, which is what made "+N this week" and "oldest waited" possible
  (bookings carry `created_at` from backend 0066).
- "Mark as unread" on a thread returns to the inbox: the thread re-reads its
  messages every few seconds, and reading is what clears the mark.

---

## Decision: Vendor redesign, step 3 — Bookings are agreed bookings only (2026-10-01)

Bookings lists what's been agreed — a contract signed, or a marketplace
request accepted before contracts — in the tabs Overview uses
(`bookingTab`: Deposit due / Confirmed / Over). Requests and unsigned
offers are Leads now.

- A row expands to the design's five steps (`bookingProgress`: contract
  sent → signed → deposit paid → event over → payment received), the
  event's details, and its money (`bookingMoney`, from the payment schedule
  when there is one).
- The vendor's move is highlighted and sorts first: payments the couple
  says they've sent (`paymentsToConfirm` — per installment, or the legacy
  deposit/balance pair), a date change to answer, and the escrow check-in or
  confirm. Cancelling keeps its confirmation and the server's guard.
- "Signed contract" opens the contract page; there's no PDF endpoint, and
  the browser's print-to-PDF covers it. "Message couple" replaces the
  design's "View client details" (no per-client history in v1).
- The one-click "Accept & send contract" for a marketplace request moved
  with requests to the Leads drawer ("Send with my usual terms").
- The shared primary Button's text is white: in dark mode the ground colour
  it used was near-black on maroon.

---

## Decision: Vendor redesign, step 4 — Messages is a hub, and conversation only (2026-10-01)

A vendor's `/messages` is the Figma design's hub (`components/vendor/MessagesHub.tsx`):
conversations (search, All/Unread, counts), the open thread, and a side
panel saying what this couple is — a booking ("View booking"), a lead
("View lead", matched through the pipeline's `conversation_id` or the
thread's booking), or neither ("Add to leads") — with the event, the
contract, and "Mark as unread". Clients keep the old list and
`/conversation` page; a vendor opening `/conversation?id=…` is forwarded to
`/messages?id=…`, so every existing link still lands.

- The thread itself (socket, 5s poll, send) is one component,
  `ConversationThread`, used by both, so live delivery can't drift between
  them.
- A price offer in a thread links to its lead's drawer ("Answer in Leads");
  nothing in Messages accepts or counters a price (the plan's rule).
- "New message" only opens a thread with a couple the vendor already has an
  account booking or request with (the confirmed assumption) — guest
  contracts have no account to message.
- "Mark as unread" closes the thread: the open thread re-reads its messages
  every few seconds, and reading is what clears the mark.
- Left out as decided: "Active now" and file attachments.

---

## Decision: Vendor redesign, step 5 — Vendor Profile in the design's layout (2026-10-01)

Vendor Profile has the design's header ("Add package"), identity card (photo,
name, category · city, "Preview public profile"), the package list, then
"About your business".

- Packages are the design's numbered, expandable rows: name (and Private),
  coverage (included hours, else duration), "best for" (the speciality),
  starting price. A row opens to "What's included" and a summary that adds
  the real fields the design doesn't show — open to offers, add-ons, listing
  — plus the existing controls: reorder, duplicate, private/public,
  preview, delete, photos and video.
- "Edit package" opens `ServicesManager`'s existing editor inside that row,
  so every field (price unit, add-ons, photos, negotiable, per-package terms)
  is edited exactly as before; a new package's editor still opens at the
  top. The page header reaches it through a ref (`ServicesManagerHandle`).
- No "Most popular" badge: nothing records which package is most popular.
- Contract defaults, saved templates, availability and reviews stay below,
  restyled; Contracts (step 7) is where contract defaults may move.

---

## Decision: Vendor redesign, step 6 — Calendar and Earnings restyled, no new behaviour (2026-10-01)

Both pages take the shell's page header and the design's tile style; the
calendar's Month/Year switch is the shared filter tabs. Nothing they do
changed, as planned. One fix rode along: Earnings' "Payment details → Edit"
pointed at Vendor Profile, but Venmo/Zelle have been on Settings since
step 0.

---

## Decision: Vendor redesign, step 7a — Contracts library and template gallery (2026-10-01)

Contracts is the design's template gallery over a document library; the
builder behind "New contract" is still today's (`/contracts/new`) until the
document editor (7b) replaces it.

- Gallery: Blank (the vendor's usual terms), the vendor's first saved
  template (opens `/contracts/new?template=<id>`, which the builder now
  reads), a "<speciality> services agreement" when nothing is saved, and
  Addendum / Cancellation shown as coming with the new editor — they need
  backend template types (plan's backend change 4).
- Saved templates moved from Vendor Profile to "Manage templates" here.
- Library: search, filters, and a table of name, client, status, last
  modified. Statuses are the plan's (Draft, Sent, Viewed, Signed, Deposit
  due, Paid, Expired, Declined, Void) plus "Confirm payment" when the
  couple says they've paid. A draft opens in the builder; anything sent or
  signed opens read-only. The hold line (opened yet, held until) stays on
  each unsigned row, as do Send/Resend, Copy link, View as client and Void.

## Decision: Vendor redesign, step 7b — a document editor; addenda and cancellations signed as attachments (2026-10-01)

**Context.** The step builder (Client → Event → Items → Payments → Terms →
Review) didn't read like the agreement a couple receives. Vendors also had
no written way to change or end a booking once it was signed.

**Decision.**

- `/contracts/new` is one document. Its title and block order go to the
  backend as `document_title` and `document_layout` (backend 0067). A terms
  block's text stays in `terms_clauses`, so the signing page is unchanged.
- The payment plan follows the total until the vendor edits it. The old
  builder got the same result by drafting the plan on arrival at Payments.
- **Copy link sends the contract too**, just without the email. Either way
  the date is held and a lead moves to Negotiation (the step 4 rule).
- **Addendum and Cancellation are signable, attached documents.** They are
  text only, belong to an agreed booking (`vendorPlan.canAttachDocument`,
  mirroring the backend), and are signed on `booking-link?d=` with their own
  token. Signing one changes nothing on the booking; both editors and the
  signing page say so. Any change to price or date still goes through the
  booking itself.
- Templates carry a `kind`. The contract editor lists only `agreement`
  templates, and the document editor lists only its own kind.

## Decision: Contract and document PDFs come from the backend (2026-10-01)

**Context.** Vendors and couples want a file of the agreement to keep.

**Decision.**

- The backend draws the PDFs (its DECISIONS #22): from the signed snapshot
  once signed, with the fingerprint.
- **The vendor's downloads go through `apiDownload`** in
  `packages/shared/lib/api.ts`. It does the same refresh-once as `apiFetch`,
  and the file is saved from a blob under the server's filename. The backend
  exposes `Content-Disposition` over CORS for this; without it, every file
  would save as "contract.pdf".
- **The couple's are plain links** (`lib/download.ts`). Their token in the
  URL is already the whole credential, as it is for the page.
- Buttons are on the contract view (the contract and each attached document)
  and on both signing pages, before and after signing.

## Decision: "Browse vendors" leaves for the client app's marketplace (2026-10-01)

**Context.** Every "Browse vendors", "See all vendors" and "Back to
marketplace" link on jornaevents.com pointed at `/browse`. That page only
redirects to Home, so a couple looking for vendors went in a circle.

**Decision.** Those links, and the signed-in "Browse vendors" tab, go to
`clientAppUrl("/marketplace")` (book.jornaevents.com/app/marketplace), where
the marketplace lives. `/browse` stays as a redirect for old bookmarks. The
signed-out header still doesn't advertise browsing; that earlier decision
stands.


## Decision: Over keeps every past booking; both apps name the same stages (2026-10-02)

**Context.** The lifecycle is Inquiry → Negotiation → Deposit due →
Confirmed → Over. `vendorPlan.bookingTab` held a past event in Over only
until its money was all confirmed, then returned null. So a fully paid
booking disappeared from every tab, at exactly the point a vendor might
want to look back at it. The client app used its own words ("Accepted —
awaiting your signature", "Booked") for the same states.

**Decision.**
- **Over is every agreed booking whose event has passed, paid or not.**
  Each Over row says Paid or Balance due (`overPill`). The Over tile
  counts balances due instead of saying "Waiting on final payment".
- **The client app names the same stages** with `lib/contract.ts`
  `bookingStage`: Requested, Contract to review, Signed · deposit due,
  Confirmed and Completed. Deposit due reads the payment schedule, as the
  vendor side does. The bundle payload has no legacy deposit fields, so a
  booking without a schedule goes straight to Confirmed once signed.
  Bookings from before contracts keep their old escrow-era labels.

## Decision: the client proposes changes to the contract; one comparison view for both sides (2026-10-02)

**Context.** Negotiation used to be price counters on a request. The user wanted one place to negotiate, the contract itself: the client proposes changes to any term, and the vendor accepts, declines or revises (backend DECISIONS #23).

**Decision.**
- **One comparison.** `lib/contractDiff` compares two versions of the terms section by section:
  - event details
  - line items, matched by id and then by name
  - payment schedule
  - terms, with word-level differences
  - policies

  `components/ContractCompare` draws it. Wide screens get columns; on a phone each change stacks, with the old value struck through and the new one highlighted. Unchanged sections fold behind "Show unchanged". The couple's signing page and the vendor's `/contracts/changes` both use it. (Superseded on the vendor side by the workspace — see below.)
- **The couple proposes on the signing page** (`booking-link/ProposeChanges`, since replaced by the workspace below; `?propose=1` opens it straight away). Their working copy is the editor's own model (`contractDraft.fromContract`). `proposalChanges` sends only the sections that differ, plus the schedule whenever the total moves. Signing stays available the whole time.
- **Ids survive editing.** `contractDraft` used to drop line and payment ids on save, so every version had new ones. They're kept now, so versions compare line by line.
- **Revise is the editor** (now inline in the workspace; the editor route still works), opened with the proposal laid over the contract (`/contracts/new?edit=…&proposal=…`). Saving sends `proposal_id`.
- **Price counters:** the panel shows only for a counter that's already open, on both sides. Starting a new one is retired.
- **The client app** names the two negotiation stages "Changes proposed" and "New version to review", and links "Propose changes" next to "Review & sign".

## Decision: negotiation happens in one workspace, from the Figma design, with drafts on the server (2026-10-02)

**Context.** The Figma Make design ("Wedding Vendor Dashboard") draws negotiation as one screen: the contract as a page with the other side's changes in red, and beside it each changed value as Original / Proposed / Your revised value, a clause checklist, Save draft and Send. What shipped first was a comparison page with Accept / Decline / Revise, where Revise opened the full editor. The user chose to rebuild to the design, replace `/contracts/changes` with it, keep drafts on the server (backend DECISIONS #24), and give the couple the same screen in this round.

**Decision.**
- **One workspace for both sides** (`components/negotiation/NegotiationWorkspace`). The host decides what Send means:
  - the vendor, with the couple's proposal open: Send with nothing changed is **Accept**, anything changed is **Revise** (`PATCH` with `proposal_id` and `proposal_note`), and **Decline** stays a separate button;
  - the vendor, with nothing open: Send is a plain edit;
  - the couple: Send is a proposal. Their own open proposal opens read-only, with Change and Withdraw.
- **Values, not sections.** `lib/negotiation` reads a version as negotiable values (date, each line's quantity and price, each payment, policies, each clause's text), matched across versions by saved id, so three versions line up. The cards show what the other side changed, what you've changed, and anything picked from "Change something else". Lines and clauses that one version lacks get checkboxes; the vendor's clause checklist also offers their saved default clauses.
- **Marks:** rose for the other side's change, gold for yours. "View original" shows the version before.
- **Where it opens:** a Negotiation lead with a sent contract opens straight into it from Leads ("Lead details" goes back to the drawer for copy link, void and archive). `/contracts/changes?id=` is the same screen full-page, for links from the contract page and notifications. The signing page opens it full-screen in place of the old proposal form, which is gone.
- **The full editor is still there** for structural changes (reordering, new packages) — nothing in the workspace replaces it.
- `lib/contractDiff` and `ContractCompare` stay: the signing page's "What changed" summary and the contract page still use them.


## Decision: rounds count turns, asks are credited to whoever asked, and the contract says when money is due (2026-10-02)

Found in a local end-to-end run of the negotiation workspace.

- **Round N is the turn of the back-and-forth** (`lib/negotiation.roundOf`): 1 for the contract, +1 for each proposal the couple sent, +1 for each answer (accepted, revised, declined). Sent → proposed → revised is Round 3.
- **Who asked for what.** On the couple's side, after the vendor answers, each difference is read against what the couple asked for (`attribute`). Their own ask the vendor took shows as theirs ("You asked for this — … accepted it", gold), not the vendor's. A countered ask shows original / you asked / theirs. An ask the vendor kept as it was says so. Only changes nobody asked for are the vendor's (rose). Items and clauses get the same labels.
- **"We emailed the link" only when we did.** The backend now returns `email_sent` (true / false / null) from create, send, lead convert, accept-with-a-proposal and accept-with-usual-terms. The app claims an email only on true, says to share the link on false, and stays neutral when it isn't told. The timeline shows "Couldn't email the link" on a failure.
- **The booking card reads the contract.** `bookingMoney.balanceDue` comes from the next unpaid payment on the schedule (`describeDue`), e.g. "Due May 31, 2030 (14 days before the event)", instead of the hard-coded "Due after the event". All payments confirmed reads as paid in full. Contracts without a schedule keep the old wording.

## Decision: signing asks for an emailed code and the e-records consent (2026-10-07)

Backend DECISIONS #27. The signing page (`booking-link/SignatureStep.tsx`, shared by contracts and attached documents) now asks for three things before it signs:

- **The typed name.** Unchanged.
- **A 6-digit code emailed to the client.** On a contract, the email typed on the form is saved first, because the code goes to the email on file.
- **The consent box.** Its words come from the backend (`esign_consent`) and are shown exactly as sent. The signature sends their version back.

The backend adds the IP address and browser and puts it all in the signed copy's certificate. The vendor app shows no client IPs. The timeline only says a code was asked for and that signed copies were emailed.

An older backend sends no `esign_consent`. Then the page signs with the name alone, as before, so this can ship ahead of the backend flag (`SIGNING_REQUIRE_CODE`).

The staging round trip signs with `STAGING_E2E_SIGNING_CODE`, which must equal the staging backend's `SIGNING_TEST_CODE`.

## Decision: the signing page checks the name and can't move the terms (2026-10-13)

From the 2026-10-05 staging walkthrough (#169, #154), with backend jorna-backend #113.

- **A different name warns, then signs.** If the typed signature isn't the client's name on the contract, the page says so (`lib/signerName.ts`, the same rule as the backend's `name_check`: case, punctuation and middle names don't count). It doesn't block, because a partner or a parent signing is a real signature. The backend records the mismatch, the certificate shows it, and the vendor's timeline reads "Signed by Bob Smith — the contract is for Asha Mehta".
- **Venue and guest count are terms.** The client fills them in only when the vendor left them blank. Once set, they're read-only on the form, with a link into negotiation. The backend refuses a change (409). A change to the client's own name, email or phone shows on the vendor's timeline (`details_updated`).
- **One cancellation sentence everywhere**: "Cancelling within N days of the event may forfeit what's been paid", the editor's wording, now also on the signing page and the PDF.
- **Signing isn't "set".** After signing, the page says "You signed with {vendor}". While the deposit or first payment hasn't arrived, it adds "Your date is secured once {vendor} receives …", which matches the vendor's "Deposit due".
- **The signing page has the wordmark only** (`SiteHeader`'s `BARE_PATHS`). Whoever is signed in, the site's navigation only leads away from the contract.

## Decision: the contract editor says what's wrong before Send (2026-10-14)

From the 2026-10-05 staging walkthrough (#166), with backend jorna-backend #114 (its DECISIONS #28), which refuses the same things.

- **Payments.** A payment due before today is a problem to fix ("“Final balance” would be due May 8, 2026, which has passed"). One due after the event is only a note under the schedule: a balance on delivery is ordinary. `contractDraft.dueDateOf` is the backend's `scheduled_date`.
- **A discount that wipes out the total** is named as the problem, and the "add a payment" problem it used to cause is gone. Negative money reads "−$500.00".
- **A date that's already taken** is said when it's picked (`lib/dateClash.ts`, the backend's `commits_vendor_date` and `booking_blocks`), not as a 409 after Send.
- **The cancellation window lives in a Cancellation section.** One place says what cancelling costs: the days, then the generated sentence, then the vendor's own words if any. A section that's only the window isn't sent as a section (`contractDraft.asSent`); the window goes as `cancellation_window_hours`, which every copy prints. Removing the section removes the window. Overtime stays under the schedule.
- **Suggested sections don't make up numbers.** Travel uses the vendor's radius and leaves the rate as `___`, which must be filled in before sending.
- **An empty custom row stays put.** It used to vanish when focus left it, and the click that left it landed on whatever moved up. Left empty, it isn't part of the contract.
- **A package's included hours** go into its line ("5 hours included"), which the client's copy, the signing page and the PDF print.
- **Hold days** outside 1–60 are said under the field instead of quietly becoming 7.
- **A contract started from a lead or a request belongs to Leads**: the back link says so and the sidebar lights Leads.
## Decision: one answer to "whose move is it" (2026-10-14)

From the 2026-10-05 staging walkthrough (#150, #151, #165, #167, #170, #135), with backend jorna-backend #114 (its DECISIONS #28).

- **The client's changes are the vendor's turn, everywhere.** Contracts and bookings carry `negotiation` (whose turn, how many changes wait on each side). `vendorPlan.contractStatus` has `changes_waiting` (`changesWaiting()`, which also counts an open proposal on the older flow). Leads reads the backend pipeline, which uses the same field. The contract page says "Asha asked for 2 changes — your turn", with Answer them as its main action.
- **Money reaches Overview.** `vendorTasks` adds the client's changes, payments the client says are sent, and overdue payments (`overdueInstallments`, due no earlier than signing, like the backend's `effective_due`). Overview's line counts them: "1 payment to confirm and 1 payment is overdue."
- **Bookings say what's late, in order.** The steps put "Paid in full" before "Event over" when the last payment is due before the event (`bookingSteps`). The remaining balance starts after the deposit, which has its own due date (#135). An overdue payment is flagged on the row and the card.
- **A negotiation reads as one turn** on the timeline ("Your client asked for 2 changes", "You accepted 1 and answered 1 other change"). The edit and resend the backend writes alongside a vendor's answer are hidden (`visibleEvents`).
- **Contracts:** All counts every contract. A declined or void one has no link to copy. A signed row says who signed, and flags a name that isn't the client's.
- **Leads:** a row names the event as well as the package. The drawer shows the time, the guest count, the client's note and the full venue. Declining can carry a note, which is emailed to the client and shown on their plan. Closed leads sit under Archived with how they ended ("You declined", "Client cancelled", …). Add a client checks the email, phone and date before saving.
- **Client app:** a request the client took off a sent plan stays on it as "You cancelled", and a vendor's decline note shows under the declined request.
## Decision: the negotiation workspace shows the contract as it would be (2026-10-14)

From the 2026-10-05 staging walkthrough (#152, #153, #155, #168), with backend jorna-backend #114.

- **The contract on the left has the reader's answers in it**, marked, as they make them (`fieldNegotiation.previewTerms`): a counter, an accepted price, a new item, a section left out. The other side's open asks stay highlighted as before.
- **The other side's note leads their turn.** It was stored and returned (`last_send.message`) but never shown.
- **Wording.** The card reads "Contract:" for the current value, not "Agreed:", before anything is agreed. When the other side kept the contract's value, it says "Arjun kept 30 days (you asked 0 days)". A counter shows the reader's own ask beside it (`your_last_ask`, new from the backend). The button says what's being sent: "Send 2 changes", "Send 1 answer and 1 change".
- **Nothing silly gets sent.** A field opened with Change but left as it was isn't sent or counted (`effectiveAnswers`). A guest count outside 1–100,000, a $0 price, or a total of $0 or less disables Send with the reason (`valueProblem`). The backend refuses the same.
- **"We emailed them" only when it's true.** The send's reply carries `email_sent`; without an email on the contract the vendor is told to send the link themselves.
## Decision: price haggling is gone; setup ends with a package (2026-10-14)

From the 2026-10-05 staging walkthrough (#162, #163) and the product review.

- **No "open to offers" anywhere.** Price-only counters were retired on 2026-10-02 (backend `POST /negotiations` is 410); changes happen in the contract. The package switch, the profile's "open to discussing price", and the "Open to offers" pills and tile on public pages are removed, and the editor stops sending `negotiable` / `open_to_price_negotiation`. The client plan's old panel already shows only for a negotiation that was open before.
- **The vendor pages wait for a first package.** `VendorSidebar` sends a vendor with no packages (archived ones count) to `/vendor-onboarding`. The wizard has only the wordmark and Sign out in its header, and "I'll add packages later" is gone. A reload carries on at the first unfinished step: packages once payment is set.
- **Wizard copy.** Step 2 is "How far you go, and how you're paid", with both optional fields labelled. A category with specialities offers "All photography" rather than a second "Photography" chip. The radius shows the new record's value straight away, and the payment error clears as a handle is typed.
- **Packages.** Prices take "1,500" and "1,500.75". A flat price reads "Price", not "Starting at". The card says "Category", not "Best for". An empty Add package says what's missing instead of relying on the browser's required bubble. "What's included" examples aren't a DJ's.
- **Client package page** (book.jornaevents.com) shows the hours, what's included and the add-ons, as the vendor site's copy does, and a flat package with hours says "A flat rate covering 5 hours".

## Decision: the client's link runs as steps (2026-10-15)

The contract link was one long page: changes at the top, the contract, then the client's details beside the signature, saved only when they signed. It now goes **Email → Details → Review → Sign** (`app/booking-link/`, `lib/linkSteps.ts`).

- **Email first, no code.** The link is still the only credential (backend DECISIONS #13) and the contract isn't hidden. The email is saved when given, so the vendor can reach them before any signature. A client may give a different email than the vendor typed; the page says the vendor will see it, and the vendor's timeline names the new address once the backend sends it (`email_to`).
- **Details saved at step 2**, not at signing. A venue or guest count the vendor set stays read-only; changing it is a change to ask for at the next step.
- **Review** is the contract with the negotiation's status on top. "Looks good — sign it", or "Ask for changes", which opens the same workspace as before. While anything is open the sign button reads "Sign it as it is". Answering the vendor's replies stays at the top of the contract.
- **Sign** is the signature card as before; the emailed code is still asked here, every time (DECISIONS #27 in the backend).
- **A returning browser starts at Review.** `localStorage` remembers that the first two steps are done for that link; without it, the steps are prefilled and cost a click each. `?propose=1` opens the workspace on reaching Review, not over the email step. The vendor's preview starts at Email, can open any step, and saves nothing.
- **Addenda and cancellation agreements** go Review → Sign. They only exist on a signed booking, whose client gave their email and details when signing the contract.

## Decision: the Bookings tab says when a client has signed (2026-10-15)

A lead becomes a booking the moment the client signs, with nothing for the vendor to do — so it's easy to miss. The Bookings tab gets a badge with the number of signed bookings the vendor hasn't opened (backend DECISIONS #30, `GET /bookings/vendor/new-count`).

- **On the server, not in the browser.** Opening a booking on the phone clears the badge on the laptop. Bookings signed before this shipped start as seen.
- **"Opened" means opening the row on Bookings** (or a link to it, `?id=`). That's what the user asked for: the badge stays until the vendor clicks the booking. Seeing it on Overview or the contract page doesn't count.
- **New rows come first** and carry a "New" pill, which goes as soon as the row opens. The sidebar re-reads its count when the page fires `jorna:bookings-seen`, since opening a row isn't a navigation.
- **Only a client's signature counts.** A request the vendor accepted was their own doing.
- An older backend without `vendor_seen_at` shows no pill and no badge, rather than every signed booking.

## Decision: every package has a contract template, and Send a contract asks which (2026-10-15)

Most contracts start from one package. Every way into a new contract — New → Send a contract, the Contracts page, a lead's Create contract, accepting a request — now opens on a picker: **Your packages**, **Your templates**, **Start from scratch** (backend DECISIONS #31).

- **A package's template follows the package until it's edited.** `packageTemplate` builds it from the package: one line at its price, the hours and "What's included" as the line's description, and the package's own cancellation and overtime where it sets them. The payment schedule, clauses and anything else come from Contracts → Defaults when it's applied, as they do for scratch. Nothing is stored, so a new price reaches it with nothing to sync.
- **The vendor's edit takes its place** — a saved template with the package's `service_id`, tagged "Edited". Editing them is the next PR (template editor); until then the editor's ⋯ "Save as a template" still saves an ordinary one.
- **Archived packages** aren't offered, nor their edits. Private (hidden) ones are — they're exactly what contracts are for.
- **Scratch** is the old Blank contract: no items, the vendor's usual terms. Answering a request from scratch keeps the requested package, as before.
- **Answering a request** puts the requested package first, marked "Requested". Picking a template for that package keeps the client's own line (the quantity and price they asked at); a template for another package is the vendor's choice.
- **The choice goes in the URL**, so a reload or Back keeps it, and the gallery's cards link straight past the picker.

## Decision: templates are edited in the contract editor, without a client or event (2026-10-16)

The second half of package templates (backend DECISIONS #31).

- **Template mode** (`/contracts/template?package=` or `?id=`) is the contract editor itself (`ContractEditor`, shared with `/contracts/new`), so a template looks and edits exactly like the contracts made from it. It leaves out the parties and event blocks (they keep their place in the order), Send and the ⋯ menu, and the problems that are each contract's own (client, date). The rail has the template's name, **Save template**, and the hold days.
- **Saving a package's template the first time** creates the vendor's edit (`service_id`); from then on it's tagged Edited and stops following the package. **Reset to package** deletes the edit and reloads the package's own.
- **Manage templates** lists every package's template (Edit, Duplicate, and Rename / Reset to package once edited), the vendor's own (Edit, Rename, Duplicate, Delete), and addenda/cancellations (as before, plus Rename and Duplicate). A duplicate is always an ordinary template, even of a package's — it doesn't follow anything.
- **⋯ Update "{template}"** in the contract editor writes the contract's items, payments and terms back to the template it started from — never the client or event. On a package's unedited template that makes it the vendor's edit.

## Decision: Leads shares the inquiry form, and says which leads came from it (2026-10-17)

Backend #66, DECISIONS #32 there; the form itself is the client app's `/inquire`.

- **"Share your inquiry form"** on Leads opens the link (with Copy and "See what clients see") and a QR code to download, for a bio, a website, a business card or an expo table. The empty Leads page points to it. The QR code is drawn in the browser (`qrcode`); nothing is stored.
- **A lead from the form** is tagged "From your inquiry form" in the drawer, its note reads "What they wrote" (it's their message, not the vendor's), and it offers **Reply by email**: it has no Messages thread, and email is how they asked to hear back. The event they named shows where a request's event does.
- **Leads carry an event and a guest count** (backend 0077). Add a client takes both, and Create contract from a lead starts with its guest count.

## Decision: Earnings is a ledger of every payment, each tied to its contract (2026-10-17)

Backend #123, DECISIONS #33 there. Spec and plan: https://claude.ai/artifact/3iXq72ZaidefdZZ2gbGvkm

- **With escrow off (production), `/my-earnings` is the ledger** (`components/earnings/LedgerView.tsx`): one row per payment from `GET /vendors/me/ledger`, grouped by the month it's due or by booking. A received payment stays in the month it was due, with "Received Sep 16" under the date. Month subtotals leave out cancelled payments. With escrow on, the Stripe-era page is unchanged.
- **The server decides each status**; `lib/ledger.ts` only filters, groups, words the history and writes the CSV (unit-tested).
- **Rows aren't one big button.** The client cell is the row's target (stretched over the row), and Confirm received, Remind client and the Contract link are their own buttons, so nothing interactive is nested. The Contract link opens the drawer at its Proof and stays on phones.
- **By booking shows each booking's whole schedule**, whatever the year or tab, so "Contract total · Received · Overdue · Still to come" adds up. Booking states are Upcoming / Done / Cancelled.
- **The drawer** has the payment's history in date order, the signed contract as proof (title, who signed, this payment's line, PDF download, cancellation agreement), and the actions. Undo asks inside the drawer first and says where the payment goes back to.
- **"I've sent this" on the booking link asks how** (the vendor's own Venmo/Zelle first, then Other), and the contract page shows "by Zelle".
- **Testing:** the e2e suite runs with escrow on for the Stripe specs. Specs named `*.noescrow.spec.ts` run in a second Playwright project against a second dev server built with escrow off (its own `.next-noescrow` folder, via `NEXT_DIST_DIR`).


## Decision: the vendor countersigns after the client (2026-10-19)

Backend #127, DECISIONS #34 there. A contract (or addendum/cancellation) the client signed now waits as `awaiting_vendor`; `signed_at` is set only by the vendor's countersignature, so everything that reads `signed_at` as "booked" stays right.

- **Where the vendor signs:** `components/vendor/CountersignPanel.tsx`, on the Leads drawer (the lead's Next step; it says `countersign`) and on `/contracts/view`, for the contract and for each document waiting on them. Typed full legal name, prefilled from the account, plus the e-records consent only while `vendor_esign_consent.given` is false. No emailed code: they're signed in.
- **Don't sign** asks for a reason (required) and says the date opens up; the client is emailed it, and their link shows it (`rejected_reason: vendor_declined_signature`).
- **Once the client has signed, nothing changes:** no Edit, Void, Resend or negotiation on the contract page, and no Archive on the lead.
- **Leads drawer → contract page after signing or declining**, with what happened as the `notice`: the lead leaves Leads as soon as it's signed, which would close the drawer.
- **Contracts list:** `vendorPlan.contractStatus` has `countersign` ("Your signature", needs you).
- **Client side:** the booking link and an attached document say "Waiting for <vendor> to sign" with nothing to pay; the client app's `bookingStage`/`contractStep` have `awaiting_vendor` (no sign task, no payment buttons), and `/contract` shows both signatures.

## Decision: the client signs the contract as the vendor laid it out (2026-10-26)

A staging run found the client's review step drew its own summary: the
package name instead of the title, no section order, overtime twice, and no
cancellation window when the vendor wrote their own cancellation wording.

- The review step renders `ContractPaper` from the booking
  (`fromContract(booking)`), the same page as the vendor's preview, the
  negotiation and the PDF. The payment dates stay below it as "How you'll
  pay", since the contract only states the rule.
- The heading line names the contract, date and total from the first step.
- The button is "Sign the contract →": with countersigning (backend
  DECISIONS #34) the client's signature doesn't book it.
- A booking both sides signed and the vendor then cancelled shows a
  Cancelled screen with the reason and what was confirmed paid (backend
  DECISIONS #37), not "withdrawn, nothing was signed". Bookings' Cancel asks
  for that reason and points to a cancellation agreement.
- Countersigning with a name that isn't the account's needs a tick
  ("I'm signing as …"); sent contracts change terms through the negotiation
  ("Change terms"), and the editor keeps the wording ("Edit wording").

## Decision: Messages labels each thread the way Leads and Bookings do (2026-10-28)

V1 of Messages is client–vendor chat with a label on every thread, so a
vendor can see where each client stands without opening it. No new backend:
the labels are the ones already on Leads and Bookings, read from the same
`GET /leads/pipeline` and vendor bookings the side panel used.

- **The rule lives in `web/src/lib/messageLabels.ts`** (`relationFor`,
  `tabFor`, `showInInbox`), moved out of `MessagesHub`, so the row, the
  header and the side panel can't disagree. Unit-tested next to it.
- **Labels:** Inquiry and Negotiation are the pipeline's stage; Booked is
  `vendorPlan.bookingTab` (signed, or approved before contracts); Closed is
  a pipeline item archived with an outcome, or a booking that was cancelled
  or refunded. Pills: gold, maroon (new tone), green, grey.
- **One label per thread, in this order:** the thread's own agreed booking;
  another agreed booking with the client that hasn't happened yet; an open
  lead or request; a past booking; then Closed. So a client who books again
  after a past event shows the new request, not the old booking.
- **Threads find the client's bookings by the client,** not only by the
  thread's own `booking_id` or the pipeline's `conversation_id`: a question
  thread shows the request or signed booking it led to, even when the
  pipeline filed that request under the booking's own thread.
- **Tabs:** All, Questions (no label), Leads & bookings (any label), Unread.
  Plan chats aren't listed, so the vendor's unread badges leave them out
  too (`GET /conversations/unread-count?include_plan_chats=false`, backend #136).
- **Plan group chats aren't listed** (`subject_type` "bundle"); a link to one
  still opens it.
- **Labels refresh with the list's 25s poll;** a failed fetch keeps the last
  good bookings or pipeline rather than wiping every label.
- Clients see no labels in V1: they have no Leads page to borrow from.

## Decision: the site root is a Welcome screen, with a page for each side (2026-10-29)

Home, For clients and For vendors were rebuilt from the Figma file "Jorna —
Welcome and choose your path". The root (`/`, `home/page.tsx`) no longer
explains Jorna itself: it asks whether you're planning a celebration or make
them happen, and sends each to `/for-clients` or `/for-vendors`, which carry
the explaining. Signed-in vendors still skip it for their dashboard
(`VendorHomeRedirect`).

- **Their own look, scoped:** Cormorant Garamond and Inter
  (`lib/landingFonts.ts`, self-hosted) and the design's palette as `--l-*`
  tokens in `app/landing.css` under `.landing`, the way `vendor-shell.css`
  scopes the dashboard. Light only in every theme: the design has no dark
  version and these pages are the front door. Shared pieces are
  `components/landing/ui.tsx`.
- **Their own header and footer.** Each page's differs, so `ChromeGate`
  hides `SiteHeader`/`SiteFooter` on `/`, `/home`, `/for-clients` and
  `/for-vendors` (`isLandingPath`). `/how-it-works` keeps the shared chrome.
- **Where actions go:** a client's go to the client app (`clientAppUrl`):
  sign-up, or `/plan` when already signed in here; browsing goes to the
  marketplace, with category chips pre-filtering it. A vendor's stay here:
  `/login?mode=register&role=vendor`, or `/vendor-onboarding` when signed
  in. The Welcome screen says "Sign in: Client · Vendor" — the client app's
  sign-in and this app's — so neither side takes a detour (2026-10-29;
  one link again once the client app moves onto this site).
- **Illustrations, labelled.** The vendors, offerings, prices and workspace
  panels are the design's examples, each captioned as illustrative — not
  live listings. The old Home's live vendor showcase went with the old
  Home.
- **The Welcome intro animation** (wordmark large in the middle, settling
  into the header, the rest fading in) is CSS, played once rather than on
  the prototype's loop, and skipped under `prefers-reduced-motion`.
- **Left out until the pages exist:** "About us" and "Help & FAQs" point at
  `/help/`; the design's Contact, Privacy and Terms links and "Get in touch"
  are omitted rather than linking to 404s (see `SiteFooter`).

## Decision: the client app moves to jornaevents.com/client (2026-10-29)

One site and one sign-in for both sides. The client app (`apps/client`)
changes basePath from `/app` to `/client` and is built into this app's
deploy, copied to `public/client` (one combined deploy, not a Worker router
or a merge into one app). The two apps already share auth localStorage keys,
so on one origin a session covers both. book.jornaevents.com keeps its Pages
project but serves only 301s to the same page here. `clientAppUrl` points at
`<origin>/client`; push notifications take their service worker path from the
page (`/app/` or `/client/`, `packages/shared/lib/push.ts`). A single sign-in
page for both sides follows separately.

## Decision: Get started, vendor sign-up and onboarding follow the entry-flow design (2026-10-29)

From the Figma Make file "Jorna-Vendor" (`EntryFlow.tsx`):

- **Get started** (`/get-started`) asks "How will you use Jorna?". Every
  landing header links to it, preselected for that page's side
  (`?as=client|vendor`); the pages' own side-specific buttons still go
  straight to their side. A client continues to the client app's sign-up, a
  vendor to this app's.
- **Vendor sign-up** (`/login?mode=register`) asks first and last name,
  email, phone and password. Username, age and city are no longer asked:
  backend #154 derives the username and leaves the rest blank, and where the
  vendor is based moves to onboarding (saved with its map point through
  `PATCH /auth/profile`, `saveHomeBase`).
- **Onboarding** is four steps — what you offer (real taxonomy: popular
  chips plus a searchable directory sheet), where you work (city, travel
  slider, "open to farther", Instagram), how clients pay you, the first
  package (the real `ServicesManager`) — then "You're set up" with the
  dashboard and the inquiry link. Resumable from the vendor's own record, as
  before; "Save and finish later" keeps what's valid and signs out, and
  coming back says "Welcome back".
- Their look is `app/entry.css` (`.entry`) and `components/entry/ui.tsx`,
  at real sizes rather than the prototype's preview scale. They draw their
  own top bar, so `ChromeGate` hides the shared chrome on these routes.
- Not built from the design: a business name (the backend has none yet —
  vendors still show by name), and the terms checkbox (no published terms to
  agree to; add it with them).

## Decision: the app icon's mark sits beside "Jorna" on the landing and entry pages (2026-10-29)

The diya-over-joined-hands mark from the app icon, without the icon's own
wordmark, now leads the "Jorna" text in the Welcome / For clients / For
vendors headers and the entry flow's top bar (replacing the design's gold
sparkle placeholder). `components/JornaMark.tsx`, images
`public/img/jorna-mark-96.png` and `-192.png`: cropped from the 1024px icon
with its white ground turned to transparency. In the maroon landing footer it
sits on a cream tile, since its purple and red strokes are drawn for a light
ground.

## Decision: one sign-in, fewer stops between the landing page and using Jorna (2026-10-29)

A walk through the journey from the landing page to a usable dashboard found
a bug and several extra stops; this removes them.

- **One sign-in for both sides** (`/app/login`). After signing in, `lib/role`
  `defaultLanding` goes by the account: a vendor to their dashboard; no vendor
  profile and signing in from the vendor side (`?role=vendor` — For vendors,
  a vendor sign-up's "Sign in") to onboarding; anyone else to the client
  dashboard, or the Plan wizard before they've planned anything
  (`clientLanding`, in the client app — `goTo` does the full page load).
  Before, every account without a vendor profile went to vendor onboarding,
  so a client signing in here was offered "What do you offer?". The client
  app's own sign-in now hands off here, carrying its page as `?next=/client/…`;
  Google sign-in routes the same way. Welcome says "Sign in" once again.
- **Signed-in clients skip Welcome** for their dashboard, as vendors already
  did (`VendorHomeRedirect`).
- **No redirect hop into the other app.** Both apps export with
  `trailingSlash`, so every link written without one cost a 308.
  `clientAppUrl`, the client app's `vendorSiteUrl` and contract links now add
  it (`@jorna/shared/lib/paths` `withTrailingSlash`).
- **"Get started" on For clients / For vendors goes straight to that side's
  sign-up**; the picker stays on Welcome, which doesn't know the side yet.

## Decision: a signed-in vendor never sees Welcome (2026-10-31)

Opening the site signed in used to paint the pre-rendered Welcome page,
then "Loading…", then the dashboard. Now the role check leaves a hint in
localStorage (`ROLE_HINT_KEY`, cleared with the session and on every new
sign-in), and `lib/welcomeBoot`, in the root layout's `<head>`, sends a
known vendor on Welcome's addresses to `/app/overview/` before anything is
drawn. Any other signed-in visitor has the page hidden until
`VendorHomeRedirect` decides; it reappears for a dead token, and after a few
seconds regardless (`html[data-leaving]` in the shared globals.css).

## Decision: signing in shows the dashboard loading, not "Finishing sign-in…" (2026-10-31)

Between Google and the dashboard, a vendor now sees the dashboard's own
skeleton (`VendorShellSkeleton`: the rail with its real tabs, and
`OverviewSkeleton`, which Overview also shows while it loads), so the
handover looks like one page arriving. Whether to show it is decided in
`<head>` by `lib/vendorishBoot` — the device's last signed-in role
(`LAST_ROLE_KEY`, kept after sign-out because it only picks a loading
screen) or a Google sign-in begun from the vendor side — and applied by CSS,
so the pre-rendered page and React agree. Anyone else still sees "Finishing
sign-in…". The skeleton fetches nothing: no session exists yet.

## Decision: business name, terms on sign-up, an honest help page (2026-11-03)

Before onboarding vendors:

- **Business name** — optional, asked in onboarding step 1 and Edit profile
  (backend 0082, `vendors.business_name`). Everywhere the web names a vendor
  it goes through `@jorna/shared/lib/vendorName`: the business name when
  set, else the person's name — the same rule as the backend's
  `services/names.py`, which names vendors in emails, PDFs and the signing
  page. Greetings to the vendor ("Good morning, Priya") stay personal.
- **Terms on sign-up** — both sign-ups (vendor `/app/login`, client
  `/client/login`) have a required "I agree to the Terms of Service and the
  Privacy Policy" box (`@jorna/shared/components/TermsAgreement`), for the
  form and for Continue with Google; acceptance is sent as `accept_terms`
  and recorded by the backend. Google sign-ups carry it across the round
  trip in `OAUTH_TERMS_KEY`. The sign-in page's Google button can make a
  new account too, so a notice under it says continuing agrees. The links
  go to `/terms/` and `/privacy/`, which 404 until the drafts in `drafts/`
  are filled in and published — shown now by the owner's decision.
- **`/help`** described escrow, Stripe payouts, refunds within 24 hours and
  a platform fee — none of which production has. Rewritten to the product
  as it is: contracts signed online, clients pay vendors directly on the
  contract's schedule, payments marked and confirmed in Jorna.

## Decision: vendors pick services from the taxonomy, not category + subcategory (2026-10-20)

Backend #130 and #131, DECISIONS #35 there.

- **The picker is shared:** `packages/shared/components/ServicePicker.tsx`, reading `GET /taxonomy` through `packages/shared/lib/taxonomy.ts` (`useTaxonomy`). The loaded taxonomy is cached in memory and in localStorage.
  - Search matches labels and synonyms ("mehendi", "pandit"). A label match ranks above a synonym, and popular services break ties. Unit-tested in `taxonomy.test.ts`.
  - Before typing, the picker shows popular chips and a "Browse all services" list grouped by category.
- **Onboarding step 1 and the profile's About section** use it for "Services you offer" and save `specialties`. The backend derives `category`, `subcategory` and `specializations` from those for older readers.
- **"Which of these do you offer?"** appears for each entry in the vendor's `service_picks_needed` (an old category such as Beauty that doesn't say which service). It goes away as soon as one of its choices is picked.
- **The package form** (`ServicesManager`) asks "What is this package?". The choices are the vendor's own services, as chips; "Something else…" opens the full picker, and saving adds that service to their specialties server-side. Under it are the details clients filter by (cuisine, venue type, capacity…), drawn by attribute type (`components/packages/AttributeFields.tsx`).
  - Changing the service clears the old service's details.
  - A package saved under a vague old category has no `service_key` yet, so editing it asks the vendor to choose before saving.
  - The free-text "Speciality" for Other is gone; Other is now a service like any other.
- **Not yet:** the client surfaces. They're next.
- **Ship order:** this needs the backend's 0080 live first. An older backend ignores `specialties`, so a new vendor would be saved as "other".

## Decision: clients see the same label on their chats (2026-11-04)

A client's chat with a vendor shows the label that vendor sees on it
(Inquiry, Negotiation, Booked, Closed), in the client app's Messages and chat
header, and on this app's `/conversation` page when a client reads there.

- **The backend works it out for the client** (`label` on each chat,
  backend DECISIONS #42): the client app has no Leads page and no single
  list of its bookings. It uses the pipeline's stage rule and
  `lib/messageLabels.ts`'s `relationFor` order, so a change to that order
  needs the same change in the backend's `message_labels.py`. The backend
  sends no label to the vendor; this app keeps working out its own.
- **On purpose, the client's label can be blank where the vendor's isn't:**
  a vendor's own lead (typed in, or added from Messages) and a request on a
  plan the client hasn't sent aren't shown to the client.
- **The words, colours and pill are shared** (`@jorna/shared`'s
  `lib/messageLabels`, `StatusPill` in `components/ui`, and the `--pill-*`
  tokens, now in `globals.css` instead of `vendor-shell.css`). The colours
  are unchanged under every theme setting; an e2e test pins them.

## Decision: vendor pages remember what they just read (2026-11-05)

Every vendor page used to start from nothing: wait for `/vendors/me`, then
for its own data, then show it. The sidebar re-read three counts on every
click, and Overview fetched the pipeline only after its other three reads.
Now the pages' opening reads go through `lib/vendorData.ts`, which
remembers them (`lib/dataCache.ts`).

- **Show what you saw, then check.** A read answered in the last 15 seconds
  isn't asked again. An older one, up to 5 minutes, is shown at once and
  refreshed behind it; the pages that showed it read again when the refresh
  lands (`useDataVersion` in their load effect's dependencies). Past 5
  minutes it isn't shown at all.
- **Any write forgets everything.** `@jorna/shared/lib/api` tells listeners
  after every non-GET request, failed or not (a 500 can come after the
  save), and a read that was in flight when the write went out isn't kept.
  So no page can show a state from before the vendor's own action. Coarse on
  purpose: a per-endpoint list of what each write invalidates would drift.
- **Signing out forgets everything,** with the other session caches.
- **Not for forms or polling.** Settings, Profile and onboarding read
  `/vendors/me` fresh, since a refresh landing mid-edit would reset the
  fields; Earnings re-reads only its numbers, not the Venmo/Zelle fields.
  Messages, threads and negotiation polls keep calling `lib/jorna.ts`
  directly: a remembered answer would put a poll one cycle behind.
- **What the client side does:** nothing yet. The shared write hook is
  there for it; the client app registers no listener.

## Decision: vendor pages show their shape while they load (2026-11-05)

Leads, Bookings, Contracts, Calendar, Earnings, Settings and Profile showed
a bare "Loading…" until their data came; only Overview had a skeleton.
Each now shows its real header at once and placeholders the size of what's
coming (`components/vendor/PageSkeleton`), so nothing jumps when it lands.

- **The header is the real one.** Its words don't depend on the data, and
  each page renders it from one `HEADING` constant, shared with its
  skeleton, so the two can't drift. Actions that need the data (New,
  Defaults, the inquiry link) wait for it.
- **Settings shows its account section at once,** as before; only the two
  sections that need the vendor (payments, Google Calendar) are
  placeholders, in their own places rather than appearing below Theme.
- **Earnings has both shapes:** the ledger's summary and list (production,
  escrow off) and the escrow page's card and list.
- **Not yet:** the contract view, editor, document and changes pages still
  say "Loading…".

## Decision: remembered reads outlive a reload, and the sidebar reads ahead (2026-11-05)

Two additions to "vendor pages remember what they just read".

- **Kept in the tab across a reload.** `lib/dataCache` also writes its answers
  to `sessionStorage`, stamped with the signed-in user's id. After a reload
  they come back only once the session confirms the same person
  (`setDataCacheOwner`, set from `lib/auth` in a layout effect, before any
  page's load); anyone else's are thrown away. The usual rules then apply:
  shown at once, refreshed behind if older than 15 seconds, never shown past
  5 minutes. A write or signing out removes them, as it does the memory.
  - **sessionStorage, not localStorage:** it ends with the tab and never
    reaches another, so a shared computer keeps nothing after the tab closes.
  - **Reads wait for the session on a reload.** The role check and the
    sidebar start before `/me` is back; while the owner is unknown and the tab
    has stored answers, a read waits for it (at most 3 seconds) instead of
    going to the network for what the tab already has. `/me` is the round
    trip a reload can't skip, so the wait costs nothing.
- **The sidebar reads ahead.** Pointing at, focusing or touching a sidebar
  link starts that page's opening reads (`prefetchFor` in `lib/vendorData`,
  the same calls the page makes), so a first visit usually finds them done.

## Decision: contract pages load like the others (2026-11-05)

The contract view, builder (new contract and template), document and
changes pages were the last to show a bare "Loading…" and to read
everything afresh on each visit.

- **Placeholders in each page's own layout** (`components/vendor/ContractSkeletons`):
  the view's centred column and paper, the builder's paper beside its side
  panel, the negotiation workspace inside its frame, the document's fields.
- **The view page remembers** its contract and attached documents
  (`contractById`, `contractDocuments` in `lib/vendorData`) and reads again
  when a refresh behind them lands, like the list pages. Pointing at a row
  on the Contracts list reads that contract ahead (`prefetchContract`);
  not a draft's, which opens in the builder.
- **An edit starts from the server.** The builder and the negotiation
  workspace still read the contract (and its proposals) fresh; only their
  supporting reads (the vendor, packages, templates, leads, bookings) come
  from memory. The document page likewise reads the document it edits
  fresh, and its bookings and templates from memory. None of them read
  again behind the person editing.

## Decision: Overview opens with one request (2026-11-05)

Overview's five reads (the vendor, bookings, leads, inbox, pipeline) go out
as one request, `GET /vendors/me/overview` (backend DECISIONS #43), when the
vendor isn't remembered (`overviewReads` in `lib/vendorData`) — sent as the
page mounts (`startOverviewEarly`), alongside the session check, not after it.

- **Measured on staging (2026-11-05, 25 runs each, medians):** a cold
  Overview load went from 184 ms (`/me` beside `/vendors/me`, then the four
  side by side) to 134 ms (`/me` beside the combined read); p90 241 → 141 ms.
  Once the vendor is remembered, though, the four side by side (130 ms) beat
  the combined read (160 ms), whose sections run one after another on the
  server — so it's used only for a cold load.

- **Each part is filed under its own read's key** (`prime` in
  `lib/dataCache`), started the moment the request goes out. Anything else
  asking for one meanwhile waits on it rather than sending its own, and the
  pages after Overview (Bookings, Leads, the sidebar) find them remembered.
  Nothing a write went out during is kept, as with every read here.
- **Falling back is per part.** A section the server sent as null, or the
  whole request failing (a backend from before the route, a blip), means
  that part reads on its own route, as before. Someone who isn't a vendor
  gets a 404 for the whole thing, and their parts aren't asked for at all.
- **The sidebar's badges wait for the session,** like the pages. Before, they
  read the moment the shell mounted, which on a full load beat the page and
  sent the pipeline twice; now they run just after the page's own load and
  share it. The badges show with the page, not a moment before it.
- **Production may differ:** staging's database is Railway's own Postgres;
  production's is Supabase, where each section likely takes longer. The
  response carries each section's server time (`timings`, and a
  `Server-Timing` header) to check there.

## Decision: a lead's next steps are message, contract, or not going ahead (2026-11-06)

In the Leads drawer, a lead (`source: "lead"`) has three buttons under Next
step and no footer:

- **Message client** opens their thread when there is one, otherwise their
  email (`mailto:`). Hidden when there's neither.
- **Create contract**, starting from the package they asked about when there
  is one.
- **Mark as not going ahead** sets the status to `lost`, which the backend
  files under Archived.

There's **no Archive button** for a lead, and **no "Mark as contacted"**.
An archived lead shows **Unarchive** instead. A lead that was not going ahead
comes back as `new` (the vendor's move again). A lead archived the old way
just leaves Archived. Requests and contracts keep their own buttons and
Archive.

## Decision: contracts are sent in the chat; no links (2026-11-06)

Backend DECISIONS #48. A contract goes out in the client's chat, and the
client signs it in their own app.

- **Messages' right panel:** **Send contract** (→ `/contracts/new?conversation=<thread>`, plus `&lead=`
  when the thread is a lead, or `?request=` for a marketplace request) when there's no open contract
  with this client; **View contract** when there is; View booking once booked. No more View lead.
- **The editor's Send is "Send in chat"** (request: "Accept & send in chat"). It needs a client: a
  thread, a lead or a request. Without one there's no Send, only Save as draft, and a line saying where
  to start. The sent screen says it's in the chat and links back to it.
- **No Copy link and no Send by email** — in the editor, the contract page, the Contracts list and the
  Leads drawer. Drafts there have **Send in chat**. Resend passes `email_client` so a contract sent by
  link before #48 is still resent by email; the backend ignores it for chat contracts.
- **New → Send a contract** opens Messages: start from the client's chat.
- Addenda and cancellation agreements still go by link for now.


## Decision: contracts start only from a lead or a chat (2026-11-07)

Follows the decision above. Every new contract goes to a client's chat, so the only ways to start one
are a lead (Leads → Create contract) and Messages' right panel (Send contract).

- **New** only shares the inquiry form, on every page. Its "Send a contract" item is gone.
- **Contracts** has no template gallery and no "Start a contract from it". **Manage templates** moved
  to the page header and edits templates only; addenda and cancellations still start there. The empty
  list points to Messages and Leads.
- **`/contracts/new` with no `lead`, `conversation` or `request`** shows "Send contracts from your
  client's chat" with links to Messages and Leads, instead of the editor. Editing an existing contract
  (`?edit=`) and template mode are unchanged.
- A declined contract's **Start a new contract** keeps its lead (or failing that its chat).

## Decision: every laptop gets the desktop version; only phones get the menu button (2026-11-13)

A vendor on a Mac in Chrome got the phone layout. A larger Chrome font size or zoom made the window
read as under 64rem, the old switch. Window size can't say "laptop", so the switch is now:

- **`desk:`** (`packages/shared/styles/globals.css`): 768px wide with a mouse or trackpad, or 1024px
  whatever the pointer. The vendor sidebar, both apps' site header links and their menu buttons
  switch on it. A sideways phone (touch only, under 1024px) and an upright iPad keep the phone
  version. Use `desk:` for any new desktop-vs-phone chrome, not `md:`/`lg:`.
- **`rail:`**: `desk:` under 1024px. The vendor sidebar shrinks to icons there (names stay for screen
  readers and as hover titles), so pages keep roughly the width their `md:` layouts were drawn for.
- **Breakpoints are px, not rem.** Same values as Tailwind's defaults, so nothing moves at the default
  font size; a bigger font size no longer pushes a page into its phone layout.
- **The page sits beside the sidebar** rather than centred in the space after it, so a wide window
  doesn't leave a gap between them.
- A layout whose fixed columns need a set width lays out by its own box: the Contracts library table
  uses `@container` / `@3xl:` instead of `md:`.

## Decision: light mode only, dark mode behind a flag (2026-11-13)

The site shows its light look everywhere by default. Dark mode is kept, not deleted, behind
`NEXT_PUBLIC_DARK_MODE_ENABLED` (`packages/shared/lib/flags.ts`), off unless `"true"`.

- **Off (production):** light only, whatever the device's setting. No Theme row in vendor Settings,
  no theme boot script, and a theme a vendor stored before is ignored.
- **On:** the light/dark switch as before: the Settings picker (Light / Dark / Match device),
  following the device by default.
- **How it's gated:** CSS can't read the variable, so the layouts put `data-dark-mode` on `<html>`
  when it's on, and every dark rule (the palettes, the `dark:` variant, `color-scheme`) requires
  it. Gating only the picker wasn't enough: the CSS also follows the device's own setting.
- The static `/help` and 404 pages are light only either way; they aren't built by Next.

## Decision: contract drafts save themselves; the chat reaches them (2026-11-14)

Drafts were being lost. An early **Save as draft** was refused by the backend (no date yet, a line
not named), and work never saved lived only in that browser's backup, keyed to the page's exact
address, so coming back from Leads instead of the chat didn't offer it. Leaving inside the app
gave no warning.

- **Autosave** (`components/contract-editor/ContractEditor.tsx`): a contract draft saves to the
  server 1.5s after the vendor stops, once it has a package (backend DECISIONS #49 requires one).
  The first save creates it — a lead turns into it — and the address moves to `?edit=<id>`
  without reloading, so a reload or coming back reopens it. Later saves update it. A status line
  under the rail's buttons says Saving / Draft saved / what's missing. Leaving the page saves
  what's pending; a failed save retries.
- **Send sends that draft** (`POST /contracts/{id}/send`), never a second contract. **Save as
  draft** becomes **Save and close** once it's saved.
- **A reopened draft** is "Edit draft" with Send, not "Edit contract" with only Save changes.
- **Not autosaved:** a sent contract (the client may be reading it — edits still wait for Save
  changes), a marketplace request's proposal, a revision, and templates.
- **The chat panel** (`lib/messageLabels.ts` `openContractFor`) finds the client's open contract
  whatever the thread's label: **Edit draft** (into the editor) for a draft, **View contract**
  otherwise. A client with an event already booked used to hide both their next draft and Send
  contract; Send contract now shows for them when nothing is open.

## Decision: no Google Calendar or weekly hours for vendors (2026-11-16)

The vendor app no longer offers a Google Calendar connection or weekly hours anywhere: the
calendar page shows Jorna bookings and holds only, and the profile has no Availability section
or "set your hours" checklist item. `GoogleCalendarCard`, `AvailabilityFields` and the
`/calendar-connected` return page are deleted. The data is ignored as well as hidden: the backend's
availability endpoint stops counting weekly hours and Google-busy days, so a vendor is free on
any day without a booking or hold, including in the marketplace date filter.

## Decision: sent changes lock the contract; Sign needs a location and a price (2026-11-16)

Backend DECISIONS #51. Once the client has sent changes, the signing page (the shared
`ContractLink`) shows "Waiting on [vendor]" in place of Sign. There's no "Sign it as it is" over
the client's own asks, no "Change your proposal" and no "Withdraw it" until the vendor answers.
The page reads this from the booking's `sign_blockers` and from its own negotiation state, so it's
right the moment the client sends. "Sign it as it is" remains only for the vendor's open changes.
With no location the review step offers "Add the location" (back to details); with no price it
waits on the vendor. The client app's contract page and plan card follow the same rule.

Expired offers leave All and "needs you" on Contracts and are listed under Declined & void, where
they can still be resent (`contractNeedsVendor` no longer counts them).

## Decision: what an account is comes with the account (2026-11-18)

Vendors sometimes saw the client app around signing in, and clients the vendor one. Every page
found out whether the account was a vendor by asking `/vendors/me` after it had drawn, and drew
the no-vendor side while it waited. A vendor who signed up and left before onboarding's first step
had no profile, so they looked exactly like a client, and the header's plain "Sign in" sent them
to the client app.

- **`/me` says what the account is** (backend #53): `is_vendor` and `signup_side`. The shared
  auth's `useAccountSide()` turns that into `"vendor"`, `"vendor-setup"` (signed up as a vendor,
  no profile yet), `"client"`, `"signed-out"`, or null while the session loads
  (`@jorna/shared/lib/accountSide`). The nav, `ChromeGate`, `ClientOnlyRoute`,
  `VendorHomeRedirect` and the pages that asked read it; `lib/role`'s cached check is gone.
- **No tabs until it's known.** `useAppNav` draws nothing while the side is null, instead of the
  no-vendor tabs.
- **Landing** (`defaultLanding(user, role)`): a vendor to the dashboard, a vendor in setup to
  onboarding from any sign-in link, an account from before sides were recorded to onboarding only
  from a vendor-side link (`?role=vendor`), and anyone else to the client app.
- **Sign-ups send their side** (`side: "vendor"` here, `"client"` in the client app), Google
  sign-ups too.
- **Google from the shared sign-in page** looks the identity up first (`/auth/google/lookup`,
  which creates nothing). A new one is asked "Are you planning an event, or a vendor?" before
  `/auth/google/register` makes the account with that side.
- **Onboarding's first step** marks the account a vendor (`setUser`), so every gate switches at
  once. Its loading effect is keyed on the account's id and location, not the account object, so
  that doesn't reload the wizard back a step.
- **An older backend** without `is_vendor`: the shared auth reads `/vendors/me` once (with one
  retry) to fill it in. If that fails it's left unset, and `defaultLanding` sends the account to
  the dashboard, which checks for itself, as before.

## Decision: a contract waits for the client's inquiry (2026-11-18)

Every contract starts from the client's inquiry form (backend DECISIONS #54), so it has the date,
event, place and guests to build from. A chat that began with a question has none of that.

- **Messages:** when the thread's `has_inquiry` is false and there's no marketplace request, the
  side panel shows **Send inquiry form** instead of Send contract (`MessagesHub`). It posts the
  `inquiry_request` card (`requestInquiryForm`); the button then reads "Inquiry form sent". The
  backend allows one a day and says so if asked again. A lead the vendor added doesn't count; only
  the client's form does. Once `has_inquiry` is true, Send contract is back.
- **The card** (`@jorna/shared/components/InquiryRequestCard`, drawn by `ConversationThread`) says
  who asked, and that a contract follows once the form is in. The client app draws the same card
  with a Fill in inquiry button.
- **The editor** opened for such a chat anyway (an old link, a bookmark) still works, with a
  warning and the same Send inquiry form button.
- **An older backend** with no `has_inquiry` keeps the old way: Send contract on every chat.

## Decision: a contract starts from everything the inquiry said (2026-11-18)

Version 1 of Contract Builder from Chat fills the contract only from the client's inquiry, exactly,
with no model. The editor already copied the name, email, phone, a future date and the guest count
from the lead. Now, in `ContractEditor`'s load:

- **The package they asked about.** A lead with a `service_id` the vendor still offers skips the
  "start from" screen and opens on that package, the way Leads' own link (`&package=`) does. It
  goes into the URL, so a reload keeps it, and the editor stays loading through the hand-off so
  the first screen doesn't flash. A package no longer offered leaves the first screen as it was.
- **As much of the place as they gave.** "Edison, NJ" now fills city and state instead of nothing.
  The venue check at Send still asks for the street, and the note above the editor says so.
- **The event, in the title.** A generated title reads "Meera Patel's Sangeet — DJ agreement". A
  package template's own title is kept: it's the vendor's.
- **Their note**, and the event type, in a "From Meera's inquiry" note above the editor, since the
  contract has no field for either.

A newer inquiry in the same thread needs nothing here: the backend updates that thread's open lead
(`inquiry_service._lead_for`), so the lead always holds the latest answers.

## Decision: "Mentioned in chat" lists, never fills (2026-11-18)

The last part of version 1 of Contract Builder from Chat, with no model. The contract editor for a
chat reads the thread's messages once (`getConversationMessages`, newest 100) and lists what they
mention since the client's latest inquiry (`lib/chatMentions`): dates and times through
[chrono-node](https://github.com/wanasit/chrono) 2.10.3, guest counts, hours and dollar amounts
through plain patterns. It runs in the browser, so it's free and no chat text leaves Jorna.

- **Evidence, not answers.** Every value is listed with the words it came from, who said it and
  when, newest first, one entry per value. "Could we do 200?" and "No, 150 max" both appear. A
  pattern can't tell what was agreed, so the vendor picks.
- **Use** applies a date, a time range, a start time or a guest count through the editor's own
  setter, so autosave and the schedule behave as for typing. Hours and amounts have no Use: which
  line an hour belongs to, or what a figure was for, isn't something a pattern can know.
- **Only what someone wrote out.** A date or time needs a digit, and a time needs a clear half of
  the day ("4pm", "16:00"; not "at 4"). chrono's relative readings ("now", "tomorrow", "six hours")
  are dropped: they resolve against the message's own timestamp and would list when a message was
  sent as if it had been proposed. Dates before today are left out.
- Offers, contracts, system lines and the inquiry itself are skipped; they're on the contract or
  in their own cards. The panel is collapsed ("3 details mentioned in chat") and shows for new
  contracts and drafts from a chat, not once one has gone out.

## Decision: agreed details come first in the panel (2026-11-18)

Propose a detail (backend DECISIONS #59) is drawn by the shared `DetailProposal` components in
both chats: a card with Agree and Decline for the side that didn't propose it, and a "Propose a
detail" form for a date, times, a guest count or one of the vendor's add-ons. In the contract
editor's Mentioned in chat panel, an agreed proposal is listed first, marked "Agreed in chat", with
Use; open, declined and replaced ones aren't listed. An agreed add-on is listed without Use until
add-on lines can be added from the panel.

## Decision: Use follows the contract (2026-11-18)

What Use does is worked out against the contract as it stands and the vendor's packages
(`lib/mentionUse`), and the panel only offers Use when that changes something:

- **Hours:** on an hourly package they're the quantity. On a package with hours included, the
  hours past them go on one "Extra hours" line at the overtime rate (blank if there's none),
  updated when a new number is said. Within the included hours, nothing changes.
- **Add-ons by name:** a message naming one of the vendor's add-ons, as whole words in any case,
  offers it. Use adds that add-on's line once, from the package on the contract if it has it. An
  agreed add-on proposal (#59) works the same way.
- **Discounts:** only a figure said as one ("$200 off", "a discount of $150") offers Use for the
  discount. Any other amount stays shown only.

Mentions are worked out with the add-ons once the packages have loaded, so the editor keeps the
chat's raw messages, not the mentions.

## Decision: Special requests is built, and off until legal says yes (2026-11-18)

The client's inquiry note can become an optional "Special requests" section of the contract, in
their own words (`lib/specialRequests`). The vendor adds it from the "From Meera's inquiry" note
and then keeps, edits or removes it like any other section; it's offered once. It's new wording
on the contract that the vendor's cleared templates don't have, so it sits behind
`SPECIAL_REQUESTS_ENABLED` (`NEXT_PUBLIC_SPECIAL_REQUESTS_ENABLED=true`), off by default, until
legal has OK'd it.

## Decision: call findings join Mentioned in chat in the contract editor (2026-12-03)

Voice calls step 6 (backend DECISIONS #64). The editor's "From your calls" group
(`components/contract-editor/FromTheCall.tsx`) lists what the chat's calls said, each finding with
its status (Agreed, Client asked, You offered, Turned down, Not settled) and the few transcript
lines it cites, the vendor's only view of a transcript, plus the questions left open. Findings of a
kind Mentioned in chat already handles go through its rules (`lib/mentionUse`), so the two panels
apply a date or a price the same way; `lib/callFindings` adds the rest: last day, location, a
package swap that keeps the line's place, deposit (a deposit-and-balance schedule for the total),
cancellation days and overtime rate. Use all takes only agreed findings, each applied on top of the
last; turned-down values are shown, never applied (special requests: see 2026-12-04). Uses are counted by field
(`call_finding_used`), never with their values. Behind `NEXT_PUBLIC_CALLS_ENABLED`.

## Decision: Special requests is on, and a call's requests go on it (2026-12-04)

Legal sign-off on the Special requests section is assumed (the owner, 2026-12-04), so
`NEXT_PUBLIC_SPECIAL_REQUESTS_ENABLED` is on for preview, staging and production builds. Use on a
request in "From your calls" now adds it to that section in the model's short wording, not the
transcript: a new section the first time, a new line after that, nothing when the text is already
there (`addSpecialRequest` in `lib/specialRequests`). The inquiry note's "Add as a Special requests
section" goes through the same function, so a section started from a call doesn't block the note.
Use all takes agreed requests too. The vendor edits or removes the section like any other.

## Decision: vendors give a private street address, vibe words and traditions (2026-12-05)

Suggest vendors v2, PR 5 (backend 0100 and 0101). Onboarding's "Where you work" step now asks for
the street address the vendor travels from, required, under the public city; the Edit profile
popup edits it, and the profile checklist asks a vendor who has none (`address_complete: false`).
It's sent as four fields (`toStreetAddress` in `@jorna/shared/lib/address`) and is private: the
backend only uses its pin, for distance in suggestions, which leave out vendors it can't place.

The popup also takes up to three vibe words — only from a vendor who sells something whose look
clients choose (`hasVisualService`: the taxonomy's `vibe_groups`) — and the traditions they know
well. A package picks up to three of its own words in the editor (`vibes`), with `vibe` sent as the
first for a backend older than 0101; a venue package also sends its address as four fields. Both
word lists come from `GET /taxonomy` (`WordPicker`), so nothing here hard-codes them beyond the
six package words an older backend falls back to.

