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
  `web/src/app/home/`, `public/_redirects`.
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
  `MobileNavMenu.tsx`, `nav.tsx`, `ui.tsx`, `VendorAccountGate.tsx`.
- **Depends on:** `lib/auth.tsx` (`useAccountSide`: the gate reads what the account is from `/me`).
- **Consumers:** every page, via the root layout.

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
  (Google identity), `web/src/app/login/`, `verify-email/` (the sign-up email code), `forgot-password/`,
  `reset-password/`, `auth/callback/`.
- **Entry points:** `AuthProvider`, `useAuth()` (defined in `auth.tsx`).
- **Depends on:** `lib/api.ts` (`configureTokens`), `lib/attention.ts`
  (cache clearing on logout).
- **Consumers:** `RootLayout`, every page gating on `user`.

## Client planning flow

- **Responsible for:** the AI bundle builder, the client's plan/dashboard, and
  the "what's still outstanding" task rules for clients.
- **Code:** `web/src/lib/planning.ts` (task rules — single source of truth,
  see `docs/ARCHITECTURE.md`), `web/src/app/bundle/`, `bundles/`, `plan/`,
  `web/src/components/BundleResults.tsx`, `PlanProgress.tsx`,
  `DraftDetails.tsx`. Suggest vendors is `web/src/app/suggest/`: the
  three-plan builder, or — with `NEXT_PUBLIC_SUGGESTIONS_ENABLED` —
  `components/SuggestFlow.tsx` (one plan for one function; swap/total
  rules in `lib/suggestions.ts`; e2e in `e2e/*.suggest.spec.ts`, run on a
  second dev server with the flag on).
- **Depends on:** `lib/jorna.ts`, `lib/types.ts`, `lib/address.ts`
  (`isCompleteLocation`).
- **Consumers:** `lib/attention.ts` reads `planning.ts` for the nav badge.
- **Full detail (booking status model, checkout/escrow, confirm/release):**
  `docs/BOOKING_FLOW.md`.

## Vendor accounts

- **Responsible for:** nothing a vendor does — that's jornaevents.com (the
  `jorna-vendor` repo). This app only sends vendors there:
  `web/src/components/VendorAccountGate.tsx` (a vendor account signed in
  here), `web/src/lib/vendorSite.ts` (links to the vendor site), and the
  old seller URLs in `public/_redirects`.
- **Still here, for clients:** `web/src/app/vendor/` (a vendor's public page)
  and `web/src/components/VendorCard.tsx`.

## Messaging & negotiation

- **Responsible for:** client↔vendor chat (pre-booking questions and
  in-booking threads), price negotiation, and date-change requests.
- **Code:** `web/src/lib/chat.ts`, `web/src/app/messages/` (events →
  categories → the list beside the open chat; grouping rules in
  `web/src/lib/messagesInbox.ts`), `web/src/components/ConversationThread.tsx`
  (one chat; `conversation/` only redirects to it)
  (each vendor chat's label from the backend's `label`, shown with
  `@jorna/shared`'s `lib/messageLabels` and `StatusPill`),
  `web/src/components/AskVendor.tsx`, `InquiryForm.tsx` + `InquiryButton.tsx` and
  `web/src/app/inquire/` (the public inquiry form, DECISIONS 2026-10-17),
  `NegotiationPanel.tsx`,
  `DateChangePanel.tsx`, `DateChangeRequest.tsx`, `ServiceSwapPanel.tsx`.
- **Depends on:** `lib/jorna.ts`, `lib/types.ts`.
- **Directory listings (backend DECISIONS #77):** a vendor with
  `listing_type: "directory"` takes no inquiry or message. Its vendor and
  package pages show `components/ContactPanel.tsx` instead (website and
  Instagram open to all; phone and email via `revealContact`, signed in), and
  `OwnerRequestSheet.tsx` ("Is this your business?"). Price labels
  ("Typical in this area", "Price on request", "From their website") come
  from `lib/listing.ts`'s `priceNote`/`cardPrice`, on cards, Compare and
  Suggest vendors. `lib/useRecordView.ts` counts page views; taps are counted
  in the panel.
  On the event board, a contacted listing is "Contacted" (the row's `label`)
  with a Contact action that opens the panel in `VendorDrawer.tsx`; Mark as
  booked and an open slot's "Booked elsewhere" use
  `components/OutsideBookingForm.tsx`, and `BudgetTab.tsx` counts those as
  "Booked outside Jorna".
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
  `AddressFields.tsx`, `CityCombobox.tsx`.
- **Depends on:** `lib/checkin.ts`, `lib/geocode.ts`, `lib/cities.ts`,
  `lib/zips.ts`, `lib/address.ts`.

## Contracts & payments

- **Responsible for:** what an accepted request becomes — the link out to
  sign on jornaevents.com, the read-only contract page, and each payment on
  a signed contract (marked sent one at a time).
- **Code:** `web/src/app/contract/`, `web/src/components/PaymentSchedule.tsx`,
  the payment block in `web/src/app/bundle/page.tsx`.
- **Depends on:** `lib/contract.ts` (sign link, `paymentRows`, due states),
  `lib/jorna.ts` `getContract` / `markInstallmentSent` (the contract's token
  endpoints — backend DECISIONS.md #17).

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

- **Code:** `web/src/app/browse/`, `marketplace/`, `service/`,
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
