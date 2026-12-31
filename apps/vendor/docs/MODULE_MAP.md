# Module Map

Navigational index: "where do I look if I need to change X?" Read
`docs/ARCHITECTURE.md` first for how these pieces fit together.

There is no automated test suite in this repo — the "Tests" line below is
included for every module so it doesn't need re-checking each time; it's
always "none, verify manually" until a test runner is added.

## Help page

- **Responsible for:** the static `/help` page. No framework, no build step.
  (The standalone marketing page that used to live at `public/index.html`
  was deleted 2026-07-31 — `/` is now permanently the app's own Home page,
  see "Root routing" in `docs/ARCHITECTURE.md`. This module is just `/help`
  now.)
- **Code:** `public/help/index.html`.
- **Entry points:** open the HTML file directly; edit CSS/JS inline.
- **Related:** does not currently share tokens with
  `web/src/app/globals.css`.

## App shell & routing

- **Responsible for:** the Next.js App Router page tree, root layout, global
  nav chrome, and the root-route special case that makes `/` serve the app's
  Home page.
- **Code:** `web/src/app/layout.tsx`, `web/src/app/page.tsx`,
  `web/src/app/home/`, `public/_redirects`. Home is the Welcome screen;
  it and `for-clients/`, `for-vendors/` are the Figma landing pages
  (2026-10, see `docs/DECISIONS.md`), sharing `components/landing/ui.tsx`,
  `app/landing.css` and `@jorna/shared/lib/landingFonts`, and drawing their own header
  and footer (`ChromeGate`'s `isLandingPath`). `how-it-works/` still uses
  `components/marketing/` (`Eyebrow.tsx`, `icons.tsx`) and the shared chrome.
- **Entry points:** `RootLayout` wraps every page with `AuthProvider`,
  `SiteHeader`, `SiteFooter`, `PushRuntime`. Mobile nav is
  `MobileNavMenu.tsx` (a slide-out sheet, not a bottom tab bar — it replaced
  one because seven client destinations didn't fit a single row).
- **Depends on:** `lib/auth.tsx`.
- **Related modules:** Shared UI shell (below).

## Shared UI shell

- **Responsible for:** header/footer chrome (including the mobile hamburger
  menu) and generic UI primitives used across pages.
- **Code:** `web/src/components/SiteHeader.tsx`, `SiteFooter.tsx`,
  `MobileNavMenu.tsx`, `nav.tsx`, `ui.tsx`,
  `ClientOnlyRoute.tsx`, `ChromeGate.tsx`, `VendorShellIfVendor.tsx`.
- **Depends on:** `lib/auth.tsx` (`useAccountSide`: role-aware nav, from `/me`), `lib/role.ts` (where a sign-in lands).
- **Client-app links:** anything a *client* follows to planning/booking
  (`/book`, `/plan`, `/bundle`, `/bundles`) goes through `lib/clientApp.ts`'s
  `clientAppUrl()` to book.jornaevents.com — those routes don't exist here.
- **Consumers:** every page, via the root layout — except the vendor-shell
  routes, where `ChromeGate` hides this chrome in favour of `VendorSidebar`
  (see "Vendor flow" below). `/messages` and `/conversation` are shared with
  clients, so there it depends on the viewer: `ChromeGate`'s
  `useVendorShell()` hides the header for a vendor, and each route's
  `layout.tsx` wraps the page in `VendorShellIfVendor`, which draws the
  sidebar for a vendor only.

## API client layer

- **Responsible for:** all communication with the external backend — auth
  headers, retry-on-401, error normalization, typed request/response
  functions, and the TypeScript types mirroring backend schemas.
- **Code:** `web/src/lib/api.ts` (transport), `web/src/lib/jorna.ts`
  (one function per endpoint), `web/src/lib/types.ts` (schemas).
- **Entry points:** `apiFetch`, `apiUpload` (api.ts); everything in
  `jorna.ts` is a consumer-facing call — add new backend calls there.
- **Depends on:** nothing in-repo (talks to the external FastAPI backend via
  `NEXT_PUBLIC_API_BASE_URL`).
- **Consumers:** effectively every page/component that fetches data.
- **Full detail:** `docs/API.md`.

## Auth

- **Responsible for:** session state, token persistence, login/register,
  Google OAuth handoff.
- **Code:** `web/src/lib/auth.tsx` (context/provider), `web/src/lib/supabase.ts`
  (Google identity), `web/src/app/login/`, `forgot-password/`,
  `reset-password/`, `auth/callback/`.
- **Entry points:** `AuthProvider`, `useAuth()` (defined in `auth.tsx`).
- **Depends on:** `lib/api.ts` (`configureTokens`), `lib/attention.ts`
  and `lib/dataCache.ts` (cache clearing on logout).
- **Consumers:** `RootLayout`, every page gating on `user`.

## Remembered reads (vendor pages)

- **Responsible for:** reusing what the vendor pages and sidebar just read,
  so moving between pages doesn't start each from nothing; forgetting it on
  any write and on sign-out.
- **Code:** `web/src/lib/dataCache.ts` (`cachedRead`, `useDataVersion`,
  `clearDataCache`, `setDataCacheOwner` for keeping answers across a
  reload), `web/src/lib/vendorData.ts` (the cached reads by name, and
  `prefetchFor`, the sidebar's read-ahead; `prefetchContract`, the Contracts
  list's; `overviewReads`, Overview's one request, filled in with `prime`).
- **Depends on:** `lib/jorna.ts` for every read; `@jorna/shared/lib/api`'s
  `onApiWrite` to forget after a write.
- **Consumers:** Overview, Leads, Contracts, Bookings, Calendar, Earnings,
  `VendorSidebar`, `MessagesHub` (its vendor id), the contract editor,
  document and negotiation pages (the vendor only), `lib/role.ts`,
  `lib/attention.ts`. Settings, Profile and onboarding still read
  `/vendors/me` fresh, and nothing that polls goes through it — see
  DECISIONS "vendor pages remember what they just read".

## Client planning flow

- **Responsible for:** the AI bundle builder, the client's plan/dashboard, and
  the "what's still outstanding" task rules for clients.
- **Code:** `web/src/lib/planning.ts` (task rules — single source of truth,
  see `docs/ARCHITECTURE.md`), `web/src/app/bundle/`, `bundles/`, `plan/`,
  `web/src/components/BundleResults.tsx`, `PlanProgress.tsx`,
  `DraftDetails.tsx`. (`overview/` is the *vendor* home, not this
  flow's — see "Vendor flow" below.)
- **Depends on:** `lib/jorna.ts`, `lib/types.ts`, `lib/address.ts`
  (`isCompleteLocation`).
- **Consumers:** `lib/attention.ts` reads `planning.ts` for the nav badge.
- **Full detail (booking status model, checkout/escrow, confirm/release):**
  `docs/BOOKING_FLOW.md`.

## Vendor flow

- **Responsible for:** vendor profile/services management, availability,
  bookings, contracts, leads, earnings, settings, and the vendor equivalent of the
  task-rules module.
- **Sidebar shell:** `web/src/app/(vendor)/layout.tsx` +
  `web/src/components/VendorSidebar.tsx` wrap every seller route under the
  `(vendor)/` route group (route groups add no path segment) —
  `overview/`, `my-bookings/`, `contracts/`, `my-calendar/`,
  `leads/`, `vendor-profile/`, `my-earnings/`, `settings/` — and Messages for
  vendors (`VendorShellIfVendor`). Since the 2026-10 redesign the shell
  carries the Figma design's palette and fonts (`app/vendor-shell.css`, see
  ARCHITECTURE "Design tokens"), a hamburger menu below `lg`, and shared
  pieces in `components/vendor/` (`ui.tsx`, `Icon.tsx`). `/clients` is gone
  (301 to `/leads`); `/my-dashboard` 301s to `/overview` (step 1), and
  `?view=leads` there forwards to `/leads`. Leads (step 2) draws the backend's
  `GET /leads/pipeline` with a per-stage drawer; its "Share your inquiry form"
  is `components/vendor/InquiryShare.tsx`. Messages (step 4) is
  `components/vendor/MessagesHub.tsx` for vendors, on the shared
  `ConversationThread`, with each thread's label from
  `lib/messageLabels.ts` (words and colours from `@jorna/shared`'s
  `lib/messageLabels`); vendors' `/conversation?id=` forwards into it. Settings
  holds account (`AccountSettings`, shared with `/account`), Venmo/Zelle,
  tentative-hold length, notifications and theme. See `docs/DECISIONS.md`.
- **Code:** `web/src/lib/vendorPlan.ts` (task rules, incl. `pipelineStage`/
  `pipelineStats`), `web/src/app/vendor/`, `(vendor)/vendor-profile/`,
  `(vendor)/my-bookings/`, `(vendor)/my-calendar/`,
  `(vendor)/my-earnings/` (escrow off: the ledger — `components/earnings/`,
  `lib/ledger.ts`; escrow on: the Stripe-era page),
  `(vendor)/overview/`, `(vendor)/contracts/`, `(vendor)/leads/`,
  `(vendor)/settings/`,
  `web/src/components/ServicesManager.tsx`, `VendorCard.tsx`,
  `VendorSidebar.tsx`, `components/vendor/`, `lib/contractTimeline.ts`.
- **Admin: directory listings (backend DECISIONS #77):** `(vendor)/admin/listings/page.tsx`
  — admins only (`user.is_admin`; others go to Overview, and the sidebar link
  shows only for admins). Import a research batch, review drafts (flags,
  source links, pin on `components/admin/PinMap.tsx`, a town picker when
  there's no pin), approve, reject; the list sorted by 30-day contacts with
  owner requests on top; `?id=` opens `components/admin/ListingEditor.tsx`,
  which reuses `ServicesManager` through its `api` prop (the admin package
  endpoints, no photos); `components/admin/TypicalPrices.tsx` sets each
  metro's ranges beside the prices vendors publish. Calls are the admin
  section at the end of `lib/jorna.ts`.
- **Claiming a listing (backend DECISIONS #78):** the editor's Claim link
  card makes a single-use link (`?request=` from an owner request's "Send
  claim link" fills in their email); `app/claim/page.tsx` is where it lands —
  a preview, sign-in or sign-up that comes back (`login` sends a sign-up with
  `next=/claim?…` there instead of onboarding), then the claim, which makes
  the account a vendor and opens Overview. There
  `components/vendor/ClaimedWelcome.tsx` shows `/vendors/me/stats` and the
  prices still to confirm.
- **Contracts (2026-09, proposals since Phase 2b):**
  - `(vendor)/contracts/page.tsx` — every contract, filterable by whose move
    it is. No list endpoint: it filters `listVendorBookings` to rows with a
    `contract_token`; status is `vendorPlan.ts`'s `contractStatus` (which
    reads a payment schedule when there is one). Rows open the detail page.
  - `(vendor)/contracts/new/page.tsx` and `contracts/template/page.tsx` render
    `components/contract-editor/ContractEditor.tsx` — the document editor: title, then
    blocks (parties, event, items, schedule, terms sections, signature) in an
    order the vendor sets, with a right rail for the total and Send / Copy
    link / Save as draft. `?lead=` converts a lead, `?edit=` reopens an
    unsigned contract, `?request=` accepts a marketplace request,
    `?template=` starts from a template. The draft model and all its
    arithmetic (totals, schedule presets, layout, templates, conversion
    to/from the API) live in `packages/shared/lib/contractDraft.ts`,
    unit-tested; each block of the document is a component in
    `components/contract-editor/`.
  - `(vendor)/contracts/document/page.tsx` — addenda and cancellation
    agreements attached to a signed booking (`?kind=`, `?booking=`, `?id=`);
    starter wording and status in `lib/attachedDocuments.ts`. The couple
    signs at `booking-link?d=` (`app/booking-link/DocumentView.tsx`).
  - `(vendor)/contracts/view/page.tsx` — one contract (`?id=`): items,
    payments with per-payment confirm, terms, timeline, send/resend, edit,
    void. A query param, not a route segment — static export.
  - The negotiation workspace (backend DECISIONS #23/#24):
    `NegotiationWorkspace` draws the contract as a page (`ContractPaper`)
    beside "Review and revise" — both in
    `packages/shared/components/negotiation/`, with `ContractCompare`, so
    the client app can use them too. `VendorNegotiation` and
    `ClientNegotiation` decide what Send means for each side. The Leads page
    opens it as a panel (`NegotiationPanel`), `(vendor)/contracts/changes/`
    as a page, and the couple's signing page full-screen. The value model
    (Original / Proposed / Yours, item and clause toggles) is
    `packages/shared/lib/negotiation.ts` and the comparison
    `packages/shared/lib/contractDiff.ts`, both unit-tested. The contract's
    types are `packages/shared/lib/contractTypes.ts`, re-exported from
    `lib/types.ts`.
  - Field-by-field negotiation (backend DECISIONS #26, behind its
    `FIELD_NEGOTIATION` flag): `FieldNegotiationWorkspace` and
    `lib/fieldNegotiation` in `packages/shared`. `VendorNegotiation` switches
    to `VendorFieldNegotiation` when `GET /contracts/{id}/negotiation`
    answers; the signing page does the same with the guest route, and gates
    signing on nothing waiting (or "Sign it as it is").
  - `lib/dateClash.ts` — whether a picked date is already taken by one of
    the vendor's bookings, the backend's rule, so the editor says so before
    Send. Unit-tested.
  - `lib/contractTemplates.ts` — templates on the account (`/contract-
    templates`), made from the builder and managed in `vendor-profile/`;
    moves any a browser saved in `localStorage` before that onto the account
    once.
  - `lib/templateChoices.ts` — what "Send a contract" offers: each package's
    template (`packageTemplate` in `packages/shared/lib/contractDraft.ts`, or
    the vendor's edit of it — a saved template with `service_id`), their own
    templates, and scratch. `components/contract-editor/TemplatePicker.tsx`
    is the editor's first screen when the URL doesn't already say which
    (`?package=`, `?template=`, `?scratch=1`).
    `/contracts/template?package=` / `?id=` is the same editor in template
    mode (no client, event or Send; Save writes the template back, Reset to
    package deletes the vendor's edit). Manage templates on `/contracts`
    edits, renames, duplicates, deletes and resets.
  - `lib/contractLink.ts` builds the client's link; `app/booking-link/` is
    the client's page (plan, clauses, signs a specific revision, marks each
    payment sent). Unsigned, it runs as steps — email, details, the
    contract, signing — with the starting step and what a browser
    remembers in `lib/linkSteps.ts` and the bar in `booking-link/Stepper.tsx`.
- **First-time setup:** `web/src/app/vendor-onboarding/` — a resumable
  3-step wizard (identity+bio, reach, first service) that both the
  register-as-vendor flow and "Start selling" route to instead of
  `vendor-profile/` directly. It shares field UI with `vendor-profile/` via
  `web/src/components/VendorProfileFields.tsx`, and reuses `ServicesManager`
  itself (via its `autoStartNew`/`onServiceAdded` props) for the service
  step rather than a second form. `vendor-profile/` assumes setup is done and
  redirects here if a user has no vendor record yet; the wizard's own test
  for "done" is having at least one service, not just a vendor record — see
  the comments in `vendor-onboarding/page.tsx` for why.
- **Depends on:** `lib/jorna.ts`, `lib/types.ts`, `lib/availability.ts`,
  `lib/pricing.ts`.
- **Consumers:** `lib/attention.ts` reads `vendorPlan.ts` for the nav badge.
  The Bookings tab's badge is separate: signed bookings the vendor hasn't
  opened, counted by the backend (`lib/newBookings.ts`; opening one on
  `my-bookings/` marks it seen and fires an event the sidebar re-reads on).
- **Related:** `web/src/app/vendor/stripe-onboard/` (+ `refresh/`, `return/`)
  — Stripe Connect onboarding redirect targets; the onboarding wizard's last
  step links to `/my-earnings` to start that flow, but doesn't build it.
- **Full detail (approve/decline, check-in, earnings/Stripe gate):**
  `docs/BOOKING_FLOW.md`.

## Messaging & negotiation

- **Responsible for:** client↔vendor chat (pre-booking questions and
  in-booking threads), price negotiation, and date-change requests.
- **Code:** `web/src/lib/chat.ts`, `web/src/app/messages/`, `conversation/`,
  `web/src/components/AskVendor.tsx`, `NegotiationPanel.tsx`,
  `DateChangePanel.tsx`, `DateChangeRequest.tsx`, `ServiceSwapPanel.tsx`.
- **Depends on:** `lib/jorna.ts`, `lib/types.ts`.
- **Design context, already built despite the docs' own framing:**
  `MESSAGING_PROPOSAL.md` and `RESCHEDULE_PROPOSAL.md` both open with
  "decisions made; not yet built," but both shipped within a day of being
  written and were never updated afterward — treat them as rationale for *why*
  this works the way it does, not as a statement that it's unbuilt. See "A
  note on the proposal docs" in `docs/BOOKING_FLOW.md` for the one real gap
  (negotiation history rendering in two places) this staleness caused.

## Booking, events & check-in

- **Responsible for:** the booked event itself — guest list/RSVP, run sheet,
  venue check-in, payment completion screens.
- **Code:** `web/src/app/book/`, `event/`, `events/`, `guests/`, `rsvp/`,
  `check-in/`, `payment-complete/`, `card-saved/`, `calendar-connected/`,
  `web/src/components/RunSheet.tsx`, `VenueCheckIn.tsx`,
  `AddressFields.tsx`, `CityCombobox.tsx`, `WordPicker.tsx` (vibe words and traditions from
  GET /taxonomy).
- **Depends on:** `lib/checkin.ts`, `lib/geocode.ts`, `lib/cities.ts`,
  `lib/zips.ts`, `lib/address.ts`.

## Reviews & moderation

- **Code:** `web/src/components/ReviewPanel.tsx`, `ModerationMenu.tsx`,
  `web/src/app/blocked/`.
- **Depends on:** `lib/jorna.ts`.

## Push notifications

- **Responsible for:** requesting permission, registering device tokens, and
  handling foreground push while the tab is open.
- **Code:** `web/src/lib/push.ts`, `firebaseConfig.ts`,
  `web/src/components/PushOptIn.tsx`, `PushRuntime.tsx`.
- **Depends on:** Firebase Cloud Messaging (external), `lib/jorna.ts` for
  token registration.

## Marketplace / browse / search

- **Code:** `web/src/app/browse/` (the only real page here — `marketplace/`
  never existed as a route; see docs/DECISIONS.md for the 2026-09 fix to
  the 18 `href="/marketplace"` links that had been 404ing), `service/`,
  `vendor-profile/`, `celebrations.ts`.
- **Depends on:** `lib/jorna.ts` (`searchVendors` and related).

## Account & profile

- **Code:** `web/src/app/account/`, `profile/`, `activity/`.
- **Depends on:** `lib/auth.tsx`, `lib/jorna.ts`.

## Build & deploy tooling

- **Responsible for:** turning `web/` into `public/app/` and shipping
  `public/` to Cloudflare Pages reliably.
- **Code:** `web/scripts/export-to-public.mjs` (copy step, runs as part of
  `npm --prefix web run build`), `scripts/deploy.mjs` (self-verifying
  deploy — see `DEPLOY.md`), `scripts/build-zips.mjs`, `wrangler.jsonc`.
- **Do not** deploy with a bare `wrangler deploy` / `wrangler pages deploy`
  for routine changes — `npm run deploy` exists because incremental uploads
  have silently dropped files before. `npm run deploy:once` is the raw
  single-shot, for when you specifically want to skip verification.

## Unpublished drafts

- **Code:** `drafts/privacy/`, `drafts/terms/`, `drafts/support/`,
  `drafts/legal/`.
- **Note:** deliberately outside `public/` so they don't ship; see
  `drafts/README.md` for why they're parked.
