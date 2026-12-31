"use client";

// Where a claim link lands (WEB_APP_URL/claim?token=…, backend DECISIONS #78).
// Jorna made a directory listing for this business; an admin checked the
// owner and sent them this link. Signed in, they take the listing over: it
// becomes their vendor profile, with its packages and the views and contacts
// it already had.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiError } from "@jorna/shared/lib/api";
import { Button, Card } from "@jorna/shared/components/ui";
import { useAuth } from "@/lib/auth";
import { clearDataCache } from "@/lib/dataCache";
import { claimListing, previewClaim, type ClaimPreview } from "@/lib/jorna";

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-[min(440px,100%-2rem)] py-20 text-center">
      <h1 className="serif text-2xl text-maroon dark:text-gold">{title}</h1>
      <div className="mt-3 text-ink-soft">{children}</div>
    </div>
  );
}

function ClaimInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const { user, loading, setUser } = useAuth();
  // Kept with the token it was read for, so a different link never shows
  // the last one's listing.
  const [loaded, setLoaded] = useState<{ token: string; preview?: ClaimPreview; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    previewClaim(token)
      .then((preview) => !cancelled && setLoaded({ token, preview }))
      .catch((err) => {
        if (cancelled) return;
        setLoaded({ token, error: err instanceof ApiError ? err.message : "We couldn't open this link. Try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!token) {
    return <Message title="This link is incomplete">Open the link from your email again, or ask Jorna for a new one.</Message>;
  }
  const current = loaded?.token === token ? loaded : null;
  if (!current || loading) return <Message title="Opening your listing…">One moment.</Message>;
  if (current.error || !current.preview) {
    return (
      <Message title="We can't use this link">
        <p>{current.error}</p>
        <p className="mt-3 text-sm">
          Write to <a className="underline" href="mailto:hello@jornaevents.com">hello@jornaevents.com</a> and we&apos;ll send a new one.
        </p>
      </Message>
    );
  }
  const p = current.preview;
  const back = `/claim?token=${encodeURIComponent(token)}`;
  const place = [p.city, p.state].filter(Boolean).join(", ");

  async function claim() {
    setBusy(true);
    setError(null);
    try {
      await claimListing(token);
      // The account is a vendor now: drop what was read while it wasn't.
      clearDataCache();
      if (user) setUser({ ...user, is_vendor: true });
      router.replace("/overview");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't go through. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-[min(480px,100%-2rem)] py-14">
      <h1 className="serif text-center text-3xl text-maroon dark:text-gold">Claim {p.business_name}</h1>
      <Card className="mt-8 grid gap-4 p-6">
        <div className="text-sm text-ink-soft">
          <p className="text-base text-ink">{p.business_name}</p>
          {place ? <p>{place}</p> : null}
          {p.website_url ? <p className="break-all">{p.website_url}</p> : null}
          <p className="mt-2">
            {p.package_count} package{p.package_count === 1 ? "" : "s"} listed by Jorna
          </p>
        </div>
        <p className="text-sm text-ink-soft">
          Once it&apos;s yours you can edit the listing, set your own prices, answer inquiries on Jorna and see how many
          clients looked you up.
        </p>
        {error ? <p className="rounded-lg bg-maroon/10 px-3 py-2 text-sm text-maroon dark:text-gold">{error}</p> : null}
        {user ? (
          <>
            <Button disabled={busy} onClick={() => void claim()}>
              {busy ? "Claiming…" : "Claim this listing"}
            </Button>
            <p className="text-xs text-ink-faint">
              Signed in as {user.email}. The listing moves to this account.
            </p>
          </>
        ) : (
          <div className="grid gap-2">
            <Link
              href={`/login?mode=register&role=vendor&next=${encodeURIComponent(back)}`}
              className="rounded-xl bg-maroon px-4 py-3 text-center text-sm font-semibold text-white"
            >
              Create an account to claim it
            </Link>
            <Link
              href={`/login?role=vendor&next=${encodeURIComponent(back)}`}
              className="text-center text-sm font-semibold text-gold hover:underline"
            >
              I already have an account
            </Link>
          </div>
        )}
        <p className="text-xs text-ink-faint">
          This link works once and expires {new Date(p.expires_at).toLocaleDateString(undefined, { month: "long", day: "numeric" })}.
        </p>
      </Card>
    </div>
  );
}

export default function ClaimPage() {
  return (
    <Suspense>
      <ClaimInner />
    </Suspense>
  );
}
