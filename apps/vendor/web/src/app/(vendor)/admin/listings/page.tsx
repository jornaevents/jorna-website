"use client";

// Directory listings, for admins (backend DECISIONS #77): vendors Jorna lists
// from public information before they join. Research batches are imported as
// hidden drafts, reviewed here, and approved; the list shows which listings
// clients are contacting, to know which vendors to approach first.
//
// One page with the editor opened by ?id=, since the app is a static export
// and can't have a route per listing.

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiError } from "@jorna/shared/lib/api";
import { Button, Field } from "@jorna/shared/components/ui";
import { useAuth } from "@/lib/auth";
import {
  approveListing,
  createListing,
  deleteListing,
  listListings,
  listOwnerRequests,
  markOwnerRequest,
  updateListing,
  type Listing,
  type OwnerRequest,
} from "@/lib/jorna";
import { FilterTabs, PageHeader } from "@/components/vendor/ui";
import { ImportPanel } from "@/components/admin/ImportPanel";
import { ListingEditor } from "@/components/admin/ListingEditor";
import { PinMap } from "@/components/admin/PinMap";
import { TypicalPrices } from "@/components/admin/TypicalPrices";
import { duplicateOf, flagLabel, metroLabel } from "@/components/admin/flags";

type Tab = "review" | "listings" | "prices";

function Draft({
  listing,
  byId,
  onChanged,
  onEdit,
}: {
  listing: Listing;
  byId: Map<string, Listing>;
  onChanged: () => void;
  onEdit: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);
  const [town, setTown] = useState({ city: listing.city ?? "", state: listing.state ?? "" });
  const needsTown = listing.latitude == null;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  const twin = duplicateOf(listing.review_flags);
  return (
    <article className="grid gap-4 rounded-2xl border border-card-edge bg-card p-5 shadow-[var(--shadow-card)] md:grid-cols-[1fr_auto]">
      <div className="grid content-start gap-2 text-sm">
        <h3 className="serif text-lg text-ink">{listing.business_name}</h3>
        <p className="text-ink-soft">
          {[listing.city, listing.state].filter(Boolean).join(", ") || "No town"} · {metroLabel(listing.metro)} ·{" "}
          {listing.package_count} package{listing.package_count === 1 ? "" : "s"}
        </p>
        <p className="text-ink-soft">
          {[listing.public_phone, listing.public_email, listing.website_url, listing.instagram_username && `@${listing.instagram_username}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {listing.bio ? <p className="line-clamp-3 text-ink-faint">{listing.bio}</p> : null}
        {listing.review_flags.length ? (
          <ul className="grid gap-0.5 text-ink">
            {listing.review_flags.map((f) => (
              <li key={f}>
                ⚑ {flagLabel(f)}
                {f === `possible_duplicate:${twin}` && byId.get(twin ?? "") ? `: ${byId.get(twin!)!.business_name}` : ""}
              </li>
            ))}
          </ul>
        ) : null}
        {listing.sources.length ? (
          <ul className="grid gap-0.5">
            {listing.sources.map((s, i) => (
              <li key={i} className="truncate">
                <span className="text-ink-faint">{s.field}: </span>
                <a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.url}</a>
              </li>
            ))}
          </ul>
        ) : null}
        {needsTown ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-48"><Field label="Town" value={town.city} onChange={(e) => setTown({ ...town, city: e.target.value })} /></div>
            <div className="w-20"><Field label="State" maxLength={2} value={town.state} onChange={(e) => setTown({ ...town, state: e.target.value })} /></div>
            <Button variant="ghost" disabled={busy || !town.city || !town.state}
              onClick={() => void run(async () => {
                const out = await updateListing(listing.vendor_id, { city: town.city, state: town.state });
                if (out.latitude == null) throw new ApiError(400, "That town isn't in the Census list. Check the spelling or type a pin in Edit.");
              })}>
              Set town
            </Button>
          </div>
        ) : null}
        {error ? <p className="text-maroon">{error}</p> : null}
        <div className="mt-1 flex flex-wrap gap-2">
          <Button disabled={busy || needsTown} onClick={() => void run(() => approveListing(listing.vendor_id))}>Approve</Button>
          <Button variant="ghost" onClick={onEdit}>Edit</Button>
          <Button variant="quiet" disabled={busy} onClick={() => setConfirmReject(true)}>Reject</Button>
        </div>
        {confirmReject ? (
          <div className="rounded-xl bg-panel p-3">
            <p className="text-ink">Reject {listing.business_name}? The draft and its packages are deleted.</p>
            <div className="mt-2 flex gap-2">
              <Button disabled={busy} onClick={() => void run(() => deleteListing(listing.vendor_id))}>Reject it</Button>
              <Button variant="ghost" onClick={() => setConfirmReject(false)}>Keep it</Button>
            </div>
          </div>
        ) : null}
      </div>
      <PinMap latitude={listing.latitude} longitude={listing.longitude} width={260} height={170} />
    </article>
  );
}

function NewListing({ onCreated }: { onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Button onClick={() => setOpen(true)}>New listing</Button>;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        createListing({ business_name: name.trim() })
          .then((l) => onCreated(l.vendor_id))
          .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't create it."));
      }}
    >
      <div className="w-64"><Field label="Business name" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
      <Button type="submit" disabled={!name.trim()}>Create</Button>
      <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      {error ? <p className="w-full text-sm text-maroon">{error}</p> : null}
    </form>
  );
}

function ListingsPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("id");
  const requestId = params.get("request") ?? undefined;
  const [tab, setTab] = useState<Tab>("review");
  const [data, setData] = useState<{ listings: Listing[]; requests: OwnerRequest[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [approvingAll, setApprovingAll] = useState(false);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!authLoading && !user?.is_admin) router.replace("/overview");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user?.is_admin) return;
    let cancelled = false;
    Promise.all([listListings(), listOwnerRequests()])
      .then(([listings, requests]) => !cancelled && setData({ listings, requests }))
      .catch((err) => !cancelled && setError(err instanceof ApiError ? err.message : "Couldn't load the listings."));
    return () => {
      cancelled = true;
    };
  }, [user, version]);

  const byId = useMemo(() => new Map((data?.listings ?? []).map((l) => [l.vendor_id, l])), [data]);
  const drafts = (data?.listings ?? []).filter((l) => l.hidden);
  const clean = drafts.filter((l) => !l.review_flags.length && l.latitude != null && l.package_count > 0);
  const sorted = [...(data?.listings ?? [])].sort(
    (a, b) => (b.contacts_30d ?? 0) - (a.contacts_30d ?? 0) || (b.views_30d ?? 0) - (a.views_30d ?? 0),
  );
  const serviceKeys = [...new Set((data?.listings ?? []).flatMap((l) => l.specialties))];
  const open = (id: string | null) => router.push(id ? `/admin/listings?id=${id}` : "/admin/listings");

  if (!user?.is_admin) return null;
  if (openId) {
    return (
      <div className="mx-auto max-w-6xl">
        <ListingEditor vendorId={openId} claimRequestId={requestId} onClose={() => open(null)} onChanged={reload} />
      </div>
    );
  }

  async function approveAll() {
    setApprovingAll(true);
    setError(null);
    const failed: string[] = [];
    for (const l of clean) {
      try {
        await approveListing(l.vendor_id);
      } catch {
        failed.push(l.business_name ?? l.vendor_id);
      }
    }
    if (failed.length) setError(`Couldn't approve ${failed.join(", ")}.`);
    setApprovingAll(false);
    reload();
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <PageHeader
        eyebrow="Admin"
        title="Directory listings"
        subtitle="Vendors Jorna lists from public information before they join."
        action={<NewListing onCreated={(id) => open(id)} />}
      />
      <FilterTabs<Tab>
        label="Listings view"
        value={tab}
        onChange={setTab}
        options={[
          { value: "review", label: "To review", count: drafts.length },
          { value: "listings", label: "All listings", count: data?.listings.length },
          { value: "prices", label: "Typical prices" },
        ]}
      />
      {error ? <p className="text-sm text-maroon">{error}</p> : null}
      {!data ? <p className="text-sm text-ink-faint">Loading…</p> : null}

      {data && tab === "review" ? (
        <>
          <ImportPanel onImported={reload} />
          {clean.length ? (
            <div className="flex items-center gap-3 text-sm text-ink-soft">
              <Button disabled={approvingAll} onClick={() => void approveAll()}>
                {approvingAll ? "Approving…" : `Approve all ${clean.length} with nothing to check`}
              </Button>
            </div>
          ) : null}
          {drafts.length ? (
            drafts.map((l) => <Draft key={l.vendor_id} listing={l} byId={byId} onChanged={reload} onEdit={() => open(l.vendor_id)} />)
          ) : (
            <p className="text-sm text-ink-faint">No drafts to review.</p>
          )}
        </>
      ) : null}

      {data && tab === "listings" ? (
        <>
          {data.requests.length ? (
            <section className="rounded-2xl border border-gold/40 bg-gold/5 p-5">
              <h2 className="serif text-lg text-ink">Owner requests</h2>
              <ul className="mt-3 grid gap-3 text-sm">
                {data.requests.map((r) => (
                  <li key={r.request_id} className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-ink">
                        <span className="font-semibold">{r.name}</span> wants to {r.action === "remove" ? "remove" : "claim"}{" "}
                        <button type="button" className="underline" onClick={() => open(r.vendor_id)}>{r.business_name}</button>
                      </p>
                      <p className="text-ink-soft">{[r.email, r.phone].filter(Boolean).join(" · ")}</p>
                      {r.message ? <p className="text-ink-faint">{r.message}</p> : null}
                    </div>
                    <div className="flex gap-2">
                      {r.action === "claim" ? (
                        <Button variant="ghost" onClick={() => router.push(`/admin/listings?id=${r.vendor_id}&request=${r.request_id}`)}>
                          Send claim link
                        </Button>
                      ) : null}
                      <Button variant="ghost" onClick={() => void markOwnerRequest(r.request_id).then(reload)}>Mark handled</Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="overflow-x-auto rounded-2xl border border-card-edge bg-card shadow-[var(--shadow-card)]">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="p-3">Name</th>
                  <th className="p-3">Services</th>
                  <th className="p-3">Town</th>
                  <th className="p-3">Checked</th>
                  <th className="p-3">Shown</th>
                  <th className="p-3">Views, 30 days</th>
                  <th className="p-3">Contacts, 30 days</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((l) => (
                  <tr key={l.vendor_id} className="cursor-pointer border-t border-card-edge hover:bg-panel" onClick={() => open(l.vendor_id)}>
                    <td className="p-3 font-semibold text-ink">{l.business_name}</td>
                    <td className="p-3 text-ink-soft">{l.specialties.join(", ")}</td>
                    <td className="p-3 text-ink-soft">{[l.city, l.state].filter(Boolean).join(", ")}</td>
                    <td className="p-3 text-ink-soft">{l.info_checked_on ?? "—"}</td>
                    <td className="p-3 text-ink-soft">{l.hidden ? "Hidden" : "Live"}</td>
                    <td className="p-3 text-ink">{l.views_30d ?? 0}</td>
                    <td className="p-3 text-ink">{l.contacts_30d ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sorted.length === 0 ? <p className="p-4 text-sm text-ink-faint">No listings yet. Import a batch on To review.</p> : null}
          </div>
        </>
      ) : null}

      {data && tab === "prices" ? <TypicalPrices serviceKeys={serviceKeys} /> : null}
    </div>
  );
}

export default function AdminListingsPage() {
  return (
    <Suspense fallback={null}>
      <ListingsPage />
    </Suspense>
  );
}
