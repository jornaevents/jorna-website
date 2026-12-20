# Drafts — not published

Anything here is deliberately outside `public/`, so `npm run deploy` doesn't
touch it.

The privacy, terms and support pages that used to live here were published on
2026-12-20 and now live in `public/privacy/`, `public/terms/`, `public/support/`
(with `public/legal/style.css`). Edit them there. `scripts/deploy.mjs` checks
they're served after each deploy and refuses to deploy while any page in
`public/` still contains `FILL:`.

Still open: the Support page has no contact email until a support inbox is
chosen (jornaevents.com receives no mail). Terms and Privacy list the
operator's address.
