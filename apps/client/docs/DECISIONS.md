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
Migrated to a Cloudflare Pages project (`jorna-events`) serving `public/`.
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

## Decision: vendors are served by jornaevents.com only

- **Date:** 2026-09-28
- **What:** The seller pages that were still here from before the vendor side
  moved to its own app — `/my-dashboard`, `/my-bookings`, `/my-calendar`,
  `/my-availability`, `/my-earnings`, `/vendor-profile`,
  `/vendor-onboarding`, `/calendar-connected`, `/vendor/stripe-onboard` —
  are deleted, with `lib/vendorPlan.ts`, the vendor tabs and the vendor-only
  components. Old URLs 301 to the same page on jornaevents.com
  (`public/_redirects`). Sign-up here is for hosts; "Become a vendor" and old
  `?role=vendor` links go to the vendor site's sign-up.
- **Why:** Two copies of the seller app had already drifted — contracts,
  templates and payment schedules exist only on jornaevents.com, so a vendor
  working here was missing most of their job. And the backend's links for
  vendors (`WEB_APP_URL`, the Google Calendar return) already point there.
- **A vendor account signing in here** sees `VendorAccountGate`: a notice
  with a link to jornaevents.com and a sign-out, on every page but the
  sign-in ones. It replaces `ClientOnlyRoute`, which guarded only five pages
  and sent vendors to the dashboard that no longer exists here. Sessions
  don't carry across (different origins), so the notice says to sign in there.

## Decision: the request form adds to a plan; only the plan asks the vendors (2026-10-16)

From the 2026-10-05 staging walkthrough (#164, #132), decided 2026-10-14: fields are required only at "Send to vendors", and the form keeps what was typed.

- **One story.** Nothing on `/book` reaches the vendor (on a draft plan), so the page says "Add to your plan", the package page's button said "Add to plan" (replaced 2026-11-17 by Send an inquiry, below), and both said the date, address and times are needed before the plan is sent — add them now or on the plan.
- **The form never disappears.** A load failure is a page of its own; a refused add is said beside the button. A past date is caught as it's typed, under the date, and holds both add buttons — it used to reach the server and replace the whole form.
- **Unset times read as unset.** The shared `TimeField` shows "--" with neither AM nor PM chosen until a time is picked (picking an hour first lands on :00 PM); it used to show 12:00 AM, which looked like an answer.
- **Add-ons are listed, not picked.** `POST /bookings` takes no add-ons, so the form lists the package's add-ons and says to mention any in the note — the vendor adds them in the contract.
- **"Add to" says where a plan stands:** nothing (draft), "sent to vendors", "partly booked", or "booked" — a plan with a signed contract was "(already sent)".
- **The form sits under Market** in the nav, with the package it came from.
- **Marketplace chips are the vendor categories** (`GET /vendors/categories`), named as vendors see them, with a second row of types for a category that has them (Beauty → Mehndi Artist). Home's picture tiles keep their friendly names and link into the same filters. `/browse` takes a signed-in client to the Marketplace.
- **Addresses:** `parseAddress` puts only a unit (Suite, Apt, Floor, #…) on line 2; a venue name stays with its street, which used to land in "Apartment, suite, floor".
- **Copy:** the plan's headcount hint goes once a count is in; "Your vendor has been asked" for one; "plan", not "bundle". The payment-complete page only mentions escrow when `ESCROW_ENABLED` is on (#132).

## Decision: anyone can send a vendor an inquiry, from their page or the link they share (2026-10-17)

*Since 2026-11-06 sending needs a client account with a confirmed email — see "an inquiry needs an account" below. Where the form lives, the honeypot and the error handling stand.*

Backend #66, DECISIONS #32 there. Decided 2026-10-17: the form lives on the vendor's page and at a link of its own; short fields; spam is a honeypot plus rate limits.

- **`/inquire?vendor=<id>` is the link vendors share** (Instagram bio, their site): the vendor's name and photo, then the form, with nothing else around it. **"Send an inquiry"** on `/vendor` opens the same form (`InquiryForm`) in a sheet.
- **No account.** Signed in, the name, email and phone are filled in. Signed out, "Ask a question" (a message thread, which needs an account) is hidden and the inquiry is the way in.
- **Name and email are required;** phone, date ("leave it blank if you're not sure yet"), event (suggested from the celebrations list), rough guest count and a message are optional.
- **Errors stay with their field.** The server's messages don't name the field, so the form maps them by what they mention (email, phone, date, guest, name); anything else is said above the button. Nothing typed is lost.
- **The honeypot** is an off-screen `website` input, sent empty by people.
- **A 429 with its own message is shown as written** (a vendor's daily cap: "try again tomorrow"); `parseError` used to replace every 429 with the generic rate-limit line.

## Decision: a returning client signs in to their dashboard (2026-10-29)

A sign-in with nowhere particular to go (no `?next=`) used to land on
`/plan` for everyone, which put a returning client back at step one of a
celebration they'd already planned. Now `lib/landing.ts` (`clientLanding`)
checks their plans and events: any at all, and they land on the dashboard
(`/bundles`); none, the Plan wizard as before. Email and Google sign-in both
use it (`app/login`, `app/auth/callback`). A `?next=` still wins.

## Decision: the app moves to jornaevents.com/client (2026-10-29)

Served beside the vendor app on one site, so one sign-in covers both: basePath
`/client` (was `/app`), built into the vendor app's deploy (see
`apps/vendor/DEPLOY.md`). This app's own Pages project now publishes only
redirects from book.jornaevents.com (`public/_redirects`), and its old help
and 404 pages are gone — jornaevents.com's serve both sides. Links into the
vendor app (`vendorSiteUrl`, contract links) are now same-origin.

## Decision: sign-in hands off to the shared one; sign-up is name, email, password; no second home page (2026-10-29)

- **Signing in** happens on the site's one sign-in page (jornaevents.com/app/login),
  which sends each account to its own dashboard. This app's `/login` keeps
  sign-up and finishing a Google sign-up, and hands a sign-in over there with
  its page as `?next=/client/…`.
- **Sign-up** asks first and last name, email and password — no username,
  age or city (backend #154 derives the username and leaves the rest blank).
- **The client root** (`/client/`, `/client/home/`) was a second landing page
  beside the site's real one. It now sends a signed-out visitor to For clients
  and a signed-in client to their dashboard; the "Home" tab is gone (it would
  be a second Dashboard), and the wordmark goes to the dashboard (signed in)
  or For clients.
- **Links to the vendor app carry their trailing slash** (`vendorSiteUrl`,
  `contractSignUrl`), so they don't cost a 308 on the way.

## Decision: each chat with a vendor shows where things stand (2026-11-04)

A chat with one vendor shows the label that vendor sees on it — Inquiry,
Negotiation, Booked or Closed — with the package, in Messages and in the
chat header. The backend sends it as `label` on each chat (backend
DECISIONS #42), worked out by the vendor app's own rule, since this app has
no Leads page or single list of bookings to work it out from.

- **No new tabs.** All / Plans / Vendors stay; the label is on the row.
- **Blank until there's something to label:** a question with no request
  yet, a plan chat, and a request on a plan not yet sent show no pill.
  A vendor adding a client to their own Leads doesn't either.
- **The header re-reads the label** when a new offer or system line
  arrives in the chat — the booking's steps land there — not on every
  message.
- Words, colours and the pill come from `@jorna/shared` (`lib/messageLabels`,
  `StatusPill`), so both apps show the same thing.

## Decision: a password sign-up confirms its email with a code (2026-11-06)

Every client who signs up with a password lands on `/verify-email` next: a
6-digit code goes to their address on arrival, and entering it carries on to
wherever sign-up was headed (`next`, else the usual landing). Google sign-ups
skip it, since Google has checked the address (backend DECISIONS #44).

- **Why now:** the inquiry form will need an account with a proved email, so
  its confirmation can repeat what the client sent.
- **No skip button,** but nothing else is blocked yet: an older account that
  never confirmed is asked at its next inquiry, not on sign-in.
- **A mistyped address is fixed on the same screen** ("Wrong email? Change
  it"), which saves the new one and sends the code there.

## Decision: an inquiry needs an account, and what was typed waits through sign-up (2026-11-06)

Backend DECISIONS #45 reverses "no account" above.

- **Anyone can fill it in.** Signed out, the button is "Create an account to send" (and "I have an account"); what they typed is kept in sessionStorage and they come back to `/inquire?vendor=` with it filled in, then press Send themselves. Nothing is sent on its own.
- **Signed in, the account is the sender:** no name or email fields, just "Sending as Priya Shah · email. Not you?" Phone stays, filled from the account.
- **An unconfirmed email goes to `/verify-email` first** (from the account's `email_verified`, or the server's 403), the draft kept the same way.
- **A vendor account never gets here**: `VendorAccountGate` already turns them away on this app; the server refuses them too.
- **Sent says they'll reply in your messages,** with a link to the thread, and that a copy was emailed.
- **Where and which package (2026-11-06, backend #46):** two optional fields — "Where's the event?" (free text, venue or just the city) and a Package dropdown of the vendor's packages that defaults to "Not sure yet". No packages loaded, no dropdown. Both are kept in the draft through sign-up.
- **A package and a date are required (2026-11-06, backend #47).** The Package dropdown has no "Not sure yet": it starts on "Choose a package", or is already set when the vendor has only one. "Event date" lost its "leave it blank" hint. A vendor with no packages listed can't be sent one here; the form says so and Send is off. The rest stays optional.

## Decision: contracts arrive in the chat and are signed here (2026-11-06)

Backend DECISIONS #48: a vendor sends a contract in the client's chat, and the client reviews, asks for changes and signs **in this app**, not on jornaevents.com's link page. The e-sign legal review has cleared.

- **The chat shows a contract card** (`kind: "contract"`, `meta.booking_id`) with Review & sign → `/contract?id=<booking>&sign=1`.
- **`/contract`** opens by booking (`?id=`, the token comes from the client's own booking) or by token (`?t=`, the plan). `?sign=1` / `?propose=1` show the steps themselves: the shared `ContractLink` (packages/shared/components/contract-link), the same component the vendor app's link page uses, with `inApp` — no email step (it's the account's) and no link message box (the chat is here). Same email code, consent and signed record.
- The plan's **Review & sign / Propose changes** open those in-app routes instead of a new tab on another site.


## Decision: four tabs, from the Jorna-Client design (2026-11-14)

First PR of the client redesign (build plan: https://claude.ai/artifact/XKAsreLS9WQP7CjDgrzgwo).
The navigation is **My Events · Explore · Messages · Account** (`components/nav.tsx`), replacing
Builder · Market · Dashboard · Needs you · Messages · Profile.

- **Laptop:** Explore, My Events and Messages in the top bar, the current one underlined; the
  account's initials open Account (`components/SiteHeader.tsx`). **Phone:** the four tabs along the
  bottom (`components/MobileTabBar.tsx`), replacing the hamburger sheet — four fit one row.
- **Old pages stay, under their tab:** Builder and Needs you open under My Events (which carries the
  Needs you count as its badge), the marketplace and booking form under Explore, the profile hub
  under Account. Each is redirected only by the PR that redesigns it, so nothing disappears before
  its replacement exists.
- **Sign out** moved off the top bar to Account, as in the design.
- **Type:** DM Sans text and Manrope headings across the client (`app/client-shell.css`), the faces
  the vendor app uses. The colours were already the design's.
- **Dark mode:** the design's moon/sun toggle renders only when `NEXT_PUBLIC_DARK_MODE_ENABLED` is on.
  The theme code moved to `packages/shared/lib/theme.ts` / `themeBoot.ts` so both apps share one
  stored choice.

## Decision: My Events is the home (2026-11-14)

Client redesign PR 2. `/bundles` (the My Events tab) is the Jorna-Client home: a greeting, three
tiles — active events, vendors booked (with how many are left to find), needs your attention (opens
Needs you) — and a card per celebration with "X of Y vendors booked". "Booked" is a vendor agreed
with (accepted, paid or done in `lib/planning`'s progress stages); slots are everything the
celebration needs. The join of events and plans moved to `lib/myEvents.ts` for the event pages to
share. The money and task detail the old card carried stay on the plan the card opens. A new client
sees the welcome with "Plan your first event".

## Decision: events are planned in a four-step builder (2026-11-14)

Client redesign PR 3. "Plan a new event" opens `components/EventBuilder.tsx`: type and name, date
and city (an end date only for a multi-day event; backend 0087), guests and budget, vendor
categories. Nothing is saved until the last step. **Create event** returns to My Events;
**Create and suggest vendors** goes to the bundle builder for the new event until the suggestions
step (PR 5) takes over. It replaces the one-screen form the dashboard had.

## Decision: each event has a workspace; the plan stays the place to manage bookings (2026-11-14)

Client redesign PR 4. `/event?id=` (a redirect to the plan before) is the event's workspace, and My
Events cards open it. Its Overview shows four tiles (vendors booked, contracts, payments, planning),
each vendor with **one status and one next step**, what's still to find, what needs the client, and
the budget.

- The status and step come from `lib/eventOverview.ts`, over `lib/contract`'s `bookingStage` and
  payment rows — the lifecycle the vendor's app names — so both sides describe a booking the same
  way: Ready to send → Requested → Contract ready / Changes received → Signed / Booked → Done.
- **Review** opens the contract; **Pay now** and **View** open the vendor drawer (progress line,
  payment schedule with "I sent this", the vendor's Venmo/Zelle from the contract).
- **The plan (`/bundle`) still does the managing** — sending requests, swapping, date changes,
  cancelling. The workspace links to it rather than rebuilding those flows; they move over when
  their own redesign does.
- **Edit event** saves the event's facts and categories. Delete shows the backend's refusal when
  plans still hang on the event.
- Guest List in the sidebar opens the existing guests page; Registry, Budget and Day-of arrive as
  tabs with their PRs (9, 10).

## Decision: Suggest vendors runs inside an event, on the builder's API (2026-11-14)

Client redesign PR 5. `/suggest?event=` asks the budget and the feel (the six package vibes), then
shows one suggested vendor per open slot in three plans — Best value, Balanced, Top rated — which
are the bundle builder's Budget / Balanced / Top Rated options (`POST /chatbot/bundles`, attached
to the event). **Add to my event** keeps the chosen plan as drafts (Ready to send in the workspace)
and deletes the other two, as `/plan` does; nothing is sent to a vendor here. A slot nothing fits
points to Explore for that category.

Not asked, because the matching engine doesn't read them yet: per-category budget weighting, "open
to out-of-state vendors" and free-text notes. Swapping or skipping a suggestion happens on the plan
after adding. `/plan` stays for building without an event.

## Decision: Explore takes the design's look; its behaviour is unchanged (2026-11-14)

Client redesign PR 6. The marketplace, vendor and package pages already did what the Jorna-Client
design shows — search and filters, packages, add-ons, an inquiry and a question — so this is a
restyle and relabel: the Explore heading, the vendor card (category, vendor, package, "From $X" and
the listing's own rating), **Get quote** for the inquiry, and **Add to my event** for adding a
package. The design's five-field search panel isn't built: the existing search box and Filters
cover the same ground with real availability behind them.

## Decision: saved vendors live on the account; Compare shows what's recorded (2026-11-14)

Client redesign PR 7 (backend 0088). A signed-in client hearts a vendor on its Explore card
(`lib/savedVendors.ts` — the heart flips at once, then the server's list is re-read); a bar under
the results says how many are selected and leads to `/compare`. Compare lays them side by side:
rating (or "New" with no reviews), reviews, starting price ("Ask for a quote" with none listed),
years in business, where they're based, then View vendor / Remove. The design's "Typical response"
and "Travel fee" rows are left out — nothing records them. Signed-out visitors see no hearts.

## Decision: chats are listed by event; one Account page (2026-11-14)

Client redesign PR 8.

- **Messages** lists chats under the event they belong to (a chat names its plan or booking; the
  plans say which event), with "Other conversations" for a question asked before anything was added
  to an event. Contract cards stay in the thread (backend DECISIONS #48); the line under the composer
  reads "Prices and changes are handled in your event."
- **Account** (`/account`) is one page with Profile, Password & sign-in, Notifications and Privacy,
  and Sign out. Privacy holds Blocked people, the dark mode switch (only with
  `NEXT_PUBLIC_DARK_MODE_ENABLED` on) and Delete account (`components/DeleteAccountSection.tsx`, the
  same checks as before). `/profile`, the old hub, redirects to it; its links to the dashboard and
  Needs you are covered by the tabs.

## Decision: the event workspace has tabs; Registry is the first (2026-11-14)

Client redesign PR 9 (backend 0089). The workspace's sections are tabs kept in the address
(`/event?id=…&tab=registry`), so one can be linked to and survives a reload. **Registry**
(`components/RegistryTab.tsx`) lists funds with optional goals, the gifts the host records against
each, and who's been thanked. Tracking only: Jorna processes no payment and guests don't see it.
The design's "Registry visitors" figure is left out — there's no public registry page to visit.

Guest List stays the existing guests page, linked from the sidebar, and the RSVP and inquiry pages
keep their working layouts (the inquiry keeps its account step); all three already take the
client's new type from PR 1.

## Decision: Budget and Day-of are event tabs (2026-11-14)

Client redesign PR 10, the last of the plan. Both were in the design but unreachable; decided
2026-11-14 to add them as workspace tabs.

- **Budget** (`components/BudgetTab.tsx`): the event's budget beside what's signed, paid and still to
  pay, then every payment on the signed contracts by month (`lib/eventOverview.ts`
  `paymentsByMonth`). Signed contracts only — one that's sent and unsigned is named underneath and
  counted once it's signed. A payment opens its vendor's drawer, where it's paid and marked sent.
- **Day-of** (`components/DayOfTab.tsx`): the plan's run sheet (`components/RunSheet`), open from the
  start, so the event and the plan can't disagree about the order of the day. Check-ins show in the
  week of the event, as they do on the plan.

## Decision: the inquiry form asks what and where; it lands in the chat as a card (2026-11-16)

Backend DECISIONS #52. On the inquiry form, **What's the event?** and **Where's the event?** are
required. Where is a City | Venue toggle: City uses the app's city autofill (`CityCombobox`, sent as
city + state), Venue is a full street address (`AddressFields`). **Guest count** is a slider (tens,
up to 1,000) beside a number box. It's required only when the chosen package is priced per guest.
The phone field is gone, since the vendor replies in the thread.

In the chat the inquiry is drawn from `meta.inquiry` as a card (`@jorna/shared` `InquiryCard`):
the package, event, date, place and guests as a list, then the note. On the vendor's side it has
**View lead**, which opens Leads with that lead (`/leads?open=lead:<id>`).

## Decision: a chat with one vendor has a sidebar (2026-11-16)

Beside a client's thread with one vendor (`components/ChatSidebar.tsx`): the vendor's card (photo,
category, place, rating, their page), the contract's standing with what to do about it (Review &
sign, Propose changes, "Waiting on [vendor]", Open the contract), and the payment schedule once
it's signed. The contract is the latest one sent in the thread, else the thread's booking. It's
all read from endpoints the app already uses, so there's no backend change. On a phone it sits
behind a **Details** button above the thread. `contractStanding` moved to `lib/contract.ts` so
the contract page and the sidebar word the status the same way.

## Decision: a package's button sends an inquiry (2026-11-17)

On a package's page and on each package card on the vendor's profile, the button is **Send an
inquiry**. It opens the inquiry form in a sheet (`InquiryButton` → `InquirySheet`) with that
package already picked (`InquiryPrefill.serviceId`), even when the vendor has others. The package
they clicked wins over the one in a saved draft. "Add to my event" (the package page) and "Book
this" (the profile) used to open `/book`, which only added a draft to a plan and reached no one.
The package page's "Add it to your plan now" note went with it. `/book` itself is unchanged, but
nothing in the app links to it any more.

## Decision: a vendor account never sees the client app (2026-11-18)

`VendorAccountGate` now wraps the header and tab bar as well as the page, and reads what the
account is from `/me` (`useAccountSide`, backend #53) instead of asking `/vendors/me` after the
page had drawn. While a signed-in session loads it shows a plain loading line, not the client app.
A vendor account sees only the notice; one that signed up as a vendor but hasn't finished
onboarding gets "Finish setting up", linking there. A browser with no stored session passes
straight through, so the static export keeps its content. The client sign-up sends
`side: "client"`, Google's too, and an existing vendor account that signs in with Google here is
sent to the vendor site.

## Decision: a question chat offers the inquiry form (2026-11-18)

Every contract starts from the client's inquiry form (backend DECISIONS #54), and a vendor can't send
one until it's in. So a chat that began with a question offers the form: while the thread's
`has_inquiry` is false, a "Ready to book?" line above the messages has **Send inquiry**. The vendor
can also send an `inquiry_request` card, drawn with `@jorna/shared/components/InquiryRequestCard` and
a **Fill in inquiry** button. Both open the existing `InquirySheet` for the thread's vendor. The
inquiry lands in this same thread (the backend reuses the client's one thread with that vendor), and
the chat re-reads the thread when it arrives, so the prompt goes and the card says "You've sent them".
An older backend with no `has_inquiry` shows neither.

## Decision: Messages opens on events, and a chat sits beside its list (2026-12-03)

With a full wedding and a birthday, the inbox was one long list and each chat a separate page.
Following the Jorna-Client design, `/messages` opens on one card per event (plus "Not tied to an
event yet"), then, for an event with more than six vendor chats, one tile per category, then
that category's chats beside the open one. Smaller events skip the tiles and list their chats
under category headings; a client with one event skips the event cards. The plan's group chats
are pinned at the top of the event. Where you are is in the URL (`event`, `cat`, `c`), and
`/conversation?id=` redirects to `/messages?c=`, so old links still work.

Each chat says which event it's about and its vendor's category (backend DECISIONS #61); an older
backend's chats fall back to their plan's event. The page is one screen tall with no footer,
and only the list and the message pane scroll. The vendor, contract and payment panels moved
into a Details drawer; Propose a detail and Send inquiry are under the composer's ＋; report
and block under ⋯. The inquiry form's "Which event is this for?" is now a real choice (the
chat's event, or the client's only one, to start with) and is sent as `event_id`.

## Decision: audio calls run app-wide, browser to browser (2026-12-03)

Voice calls step 2 (backend DECISIONS #62). `@jorna/shared/components/calls/CallProvider` is
mounted once in each app's layout (`CallRuntime`), so a call keeps going while you move between
pages and rings on any page: web push is off in production, so it asks `/calls/incoming` every
four seconds. Chat headers only hold a `CallButton`, shown when `lib/calls` `canCall` says the
chat is one vendor and one client after the client's inquiry. Audio is peer-to-peer
(`lib/callSession`), set up over the conversation socket the provider opens for the call itself.
Each person is asked about recording before audio connects; declining still lets them talk.
Behind `NEXT_PUBLIC_CALLS_ENABLED` (and the backend's `CALLS_ENABLED`) until the legal review.

## Decision: each side records its own microphone (2026-12-03)

Voice calls step 4 (backend DECISIONS #63). On a call both people agreed to record,
`@jorna/shared/lib/callRecorder` records only this browser's microphone once the call connects,
in 30-second pieces (Opus in WebM, MP4 on Safari, 24 kbps) uploaded one at a time in order, each
retried up to three times. Hanging up, or the call ending, stops it and sends the last piece
marked final; a browser that can't record still sends an empty final so the transcript doesn't
wait on it. Neither app shows a transcript.

## Decision: Suggest vendors plans one function at a time (2026-12-05)

Suggest vendors v2 (backend DECISIONS #73), behind `NEXT_PUBLIC_SUGGESTIONS_ENABLED` and the
backend's `SUGGESTIONS_ENABLED`; off, `/suggest` stays the three-plan bundle builder.
`components/SuggestFlow.tsx` asks for the function's guests and street address (saved to the
function — the engine measures distance from it; optional once a venue is booked), the budget,
the event's traditions and up to three vibe-board photos (saved to the event), then shows one
pick per open slot with alternatives to swap in. An event with no functions gets one named after
it. The total is recomputed on the page from what's shown (`lib/suggestions.ts`), naming slots
priced on request instead of counting them. Add and Undo go through
`/events/{id}/suggestions/accept`, which makes and deletes drafts; a pick already on the event
isn't offered again, since accept would book it twice. The photo step is asked whenever the board
has photos: open slots are the old slot keys, which the client's taxonomy can't place in a group.
