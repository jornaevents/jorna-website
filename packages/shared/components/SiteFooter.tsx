// Links out of the app and back to the marketing site.
//
// The app is served under basePath "/app", and next/link prefixes that onto
// every href — so <Link href="/"> lands on the app's own home, not the
// marketing page. Escaping the basePath needs a plain anchor.
//
// It points at /help/ rather than "/", because the root now redirects into
// the app: linking to "/" would send anyone trying to leave straight back in.
//
// Terms / Privacy / Support are static pages beside the app (vendor
// public/), so they're plain anchors too. App Store guideline 1.2 wants an app
// carrying user content to make them reachable from inside the app.

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line-soft py-8">
      <div className="mx-auto flex w-[min(var(--container-wide),100%-2rem)] flex-wrap items-center justify-between gap-3 text-sm">
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <a href="/help/" className="text-ink-soft transition hover:text-ink">
            ← About Jorna
          </a>
          <a href="/terms/" className="text-ink-soft transition hover:text-ink">
            Terms
          </a>
          <a href="/privacy/" className="text-ink-soft transition hover:text-ink">
            Privacy
          </a>
          <a href="/support/" className="text-ink-soft transition hover:text-ink">
            Support
          </a>
        </nav>
        <p className="text-ink-faint">
          <span className="text-gold">✦</span> Jorna — the South Asian celebration
          marketplace
        </p>
      </div>
    </footer>
  );
}
