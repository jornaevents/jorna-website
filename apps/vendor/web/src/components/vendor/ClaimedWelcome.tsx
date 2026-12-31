"use client";

// Overview's welcome for a business that claimed the listing Jorna made for
// it (backend DECISIONS #78): what the listing already brought in, and the
// prices Jorna put on it that they haven't made their own yet. Setting a
// package's price on the profile makes it theirs. Shown for the first 60
// days, or for as long as a price is left to confirm.

import { useEffect, useState } from "react";
import Link from "next/link";
import { getMyStats, type MyStats } from "@/lib/jorna";

const SHOW_DAYS = 60;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ClaimedWelcome({ claimedAt }: { claimedAt: string }) {
  // Whether it's still recent is worked out when the numbers arrive, not
  // during render.
  const [loaded, setLoaded] = useState<{ stats: MyStats; recent: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyStats()
      .then((stats) => {
        if (cancelled) return;
        const days = (Date.now() - new Date(claimedAt).getTime()) / 86_400_000;
        setLoaded({ stats, recent: days <= SHOW_DAYS });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [claimedAt]);

  if (!loaded) return null;
  const { stats } = loaded;
  if (!loaded.recent && stats.prices_to_confirm === 0) return null;

  return (
    <section aria-labelledby="claimed-welcome" className="mb-4 rounded-xl border border-gold/50 bg-gold/10 p-5 text-sm">
      <h2 id="claimed-welcome" className="serif text-xl text-ink">Your listing is yours now</h2>
      <p className="mt-2 text-ink-soft">
        While Jorna listed you, {plural(stats.views, "client view")} and {plural(stats.contacts, "contact")} came from{" "}
        {plural(stats.clients, "client")}
        {stats.contacts_with_event ? `, ${stats.contacts_with_event} with an event planned` : ""}. New inquiries now come to
        you on Jorna.
      </p>
      {stats.prices_to_confirm ? (
        <p className="mt-3 text-ink">
          {plural(stats.prices_to_confirm, "package")} still show{stats.prices_to_confirm === 1 ? "s" : ""} a price Jorna
          estimated.{" "}
          <Link className="font-semibold text-gold underline" href="/vendor-profile">
            Set your prices
          </Link>
          : opening a package and saving it, even unchanged, makes its price yours.
        </p>
      ) : null}
    </section>
  );
}
