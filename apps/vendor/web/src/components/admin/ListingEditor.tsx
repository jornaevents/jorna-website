"use client";

// One directory listing, as an admin edits it (backend DECISIONS #77):
// details, contact, admins-only notes, its packages through the ordinary
// package form, and its numbers. Destructive actions confirm in the page.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { Button, Field } from "@jorna/shared/components/ui";
import { ServicePicker } from "@jorna/shared/components/ServicePicker";
import { useTaxonomy } from "@jorna/shared/lib/taxonomy";
import { ServicesManager, type PackageApi } from "@/components/ServicesManager";
import {
  approveListing,
  createListingClaim,
  createListingPackage,
  deleteListing,
  deleteListingPackage,
  getListing,
  listingStats,
  listListingClaims,
  listVendorCategories,
  revokeListingClaim,
  updateListing,
  updateListingPackage,
  type Listing,
  type ListingFields,
  type ListingClaim,
  type ListingStats,
  type PriceSource,
} from "@/lib/jorna";
import type { ServiceItem, TaxonomyCategory, VendorDetail } from "@/lib/types";
import { PinMap } from "./PinMap";
import { flagLabel, METROS } from "./flags";

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-card-edge bg-card p-5 shadow-[var(--shadow-card)]">
      <h2 className="serif text-lg text-ink">{title}</h2>
      {hint ? <p className="mt-0.5 text-sm text-ink-faint">{hint}</p> : null}
      <div className="mt-4 grid gap-3">{children}</div>
    </section>
  );
}

type Form = Record<
  | "business_name" | "bio" | "city" | "state" | "travel_radius_miles" | "latitude" | "longitude"
  | "public_phone" | "public_email" | "website_url" | "instagram_username" | "metro" | "admin_notes"
  | "info_checked_on",
  string
> & { services: string[] };

function toForm(l: Listing): Form {
  const s = (v: unknown) => (v == null ? "" : String(v));
  return {
    business_name: s(l.business_name), bio: s(l.bio), city: s(l.city), state: s(l.state),
    travel_radius_miles: s(l.travel_radius_miles), latitude: s(l.latitude), longitude: s(l.longitude),
    public_phone: s(l.public_phone), public_email: s(l.public_email), website_url: s(l.website_url),
    instagram_username: s(l.instagram_username), metro: s(l.metro), admin_notes: s(l.admin_notes),
    info_checked_on: s(l.info_checked_on), services: l.specialties ?? [],
  };
}

function changes(form: Form, l: Listing): ListingFields {
  const before = toForm(l);
  const out: ListingFields = {};
  const text = ["business_name", "bio", "city", "state", "public_phone", "public_email", "website_url",
    "instagram_username", "metro", "admin_notes", "info_checked_on"] as const;
  for (const k of text) if (form[k] !== before[k]) out[k] = form[k].trim() || null;
  if (form.travel_radius_miles !== before.travel_radius_miles) {
    out.travel_radius_miles = form.travel_radius_miles ? Number(form.travel_radius_miles) : null;
  }
  if (form.latitude !== before.latitude || form.longitude !== before.longitude) {
    out.latitude = form.latitude ? Number(form.latitude) : null;
    out.longitude = form.longitude ? Number(form.longitude) : null;
  }
  if (form.services.join() !== before.services.join()) out.services = form.services;
  return out;
}

const SOURCE_LABEL: Record<PriceSource, string> = {
  vendor: "The vendor's own",
  published: "From their website",
  typical: "Typical for the area",
  on_request: "Price on request",
};

/** Where each package's price came from; the package form itself doesn't ask. */
function PriceSources({ packages, onChanged }: { packages: ServiceItem[]; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  async function set(p: ServiceItem, source: PriceSource, checked?: string) {
    setError(null);
    try {
      await updateListingPackage(p.service_id, { price_source: source, price_checked_on: checked ?? p.price_checked_on ?? null });
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't change that price.");
    }
  }
  if (!packages.length) return null;
  return (
    <div className="grid gap-2">
      {packages.map((p) => (
        <div key={p.service_id} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-40 font-semibold text-ink">{p.name}</span>
          <select
            aria-label={`Where ${p.name}'s price came from`}
            className="rounded-lg border border-card-edge bg-card px-2 py-1.5"
            value={p.price_source ?? "published"}
            onChange={(e) => void set(p, e.target.value as PriceSource)}
          >
            {(["published", "typical", "on_request"] as const).map((s) => (
              <option key={s} value={s}>{SOURCE_LABEL[s]}</option>
            ))}
          </select>
          {p.price_source === "published" ? (
            <input
              type="date"
              aria-label={`${p.name} price checked on`}
              className="rounded-lg border border-card-edge bg-card px-2 py-1.5"
              defaultValue={p.price_checked_on ?? ""}
              onBlur={(e) => e.target.value !== (p.price_checked_on ?? "") && void set(p, "published", e.target.value)}
            />
          ) : null}
          <span className="text-ink-faint">
            {p.price_source === "typical" && p.price_low != null
              ? `$${p.price_low.toLocaleString()} to $${(p.price_high ?? 0).toLocaleString()}`
              : p.price_source === "on_request"
                ? "No range set for this service and metro"
                : null}
          </span>
        </div>
      ))}
      {error ? <p className="text-sm text-maroon">{error}</p> : null}
    </div>
  );
}

function Stats({ vendorId }: { vendorId: string }) {
  const [stats, setStats] = useState<ListingStats | null>(null);
  useEffect(() => {
    let cancelled = false;
    listingStats(vendorId).then((s) => !cancelled && setStats(s)).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [vendorId]);
  if (!stats) return <p className="text-sm text-ink-faint">Loading…</p>;
  const line = (rec: Record<string, number>) =>
    Object.entries(rec).map(([k, n]) => `${k}: ${n}`).join(", ") || "None yet";
  return (
    <div className="grid gap-2 text-sm text-ink-soft">
      <p className="text-ink">
        {stats.views} view{stats.views === 1 ? "" : "s"}, {stats.contacts} contact{stats.contacts === 1 ? "" : "s"} from{" "}
        {stats.clients} client{stats.clients === 1 ? "" : "s"}; {stats.contacts_with_event} for a planned event.
      </p>
      <p>Taps: {line(stats.taps)}</p>
      <p>By month: {stats.monthly.map((m) => `${m.month} ${m.views} views, ${m.contacts} contacts`).join("; ") || "None yet"}</p>
      <p>Event types: {line(stats.by_event_type)}</p>
      <p>Event months: {line(stats.by_event_month)}</p>
      <p>Guests: {line(stats.by_guest_count)}</p>
      <p>Budgets: {line(stats.by_budget)}</p>
    </div>
  );
}

// A claim link hands the listing to its owner (backend DECISIONS #78). Check
// it's really them first, e.g. by calling the listed number. The link is
// shown once, right after it's made; a new one cancels the open ones.
function ClaimLinks({ vendorId, requestId }: { vendorId: string; requestId?: string }) {
  const [claims, setClaims] = useState<{ vendorId: string; rows: ListingClaim[] } | null>(null);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const reload = useCallback(
    () => listListingClaims(vendorId).then((rows) => setClaims({ vendorId, rows })).catch(() => {}),
    [vendorId],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  async function make(send: boolean) {
    setBusy(true);
    setNote(null);
    try {
      const c = await createListingClaim(vendorId, {
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(requestId ? { request_id: requestId } : {}),
        send_email: send,
      });
      setLink(c.claim_url);
      setNote(send ? (c.email_sent ? `Emailed to ${c.email}.` : "Made, but the email didn't send. Copy the link instead.") : null);
      await reload();
    } catch (err) {
      setNote(err instanceof ApiError ? err.message : "That didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  const rows = claims?.vendorId === vendorId ? claims.rows : [];
  return (
    <div className="grid gap-3 text-sm">
      <Field label="Owner's email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
        hint={requestId ? "Leave empty to use the email from their request." : "Needed only to email the link."} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void make(false)}>Make a link</Button>
        <Button variant="ghost" disabled={busy || (!email.trim() && !requestId)} onClick={() => void make(true)}>
          Make and email it
        </Button>
      </div>
      {link ? (
        <div className="grid gap-1 rounded-xl bg-panel p-3">
          <span className="text-ink-soft">Copy it now; it won&apos;t be shown again.</span>
          <code className="break-all text-ink">{link}</code>
          <div>
            <Button variant="quiet" onClick={() => void navigator.clipboard?.writeText(link).then(() => setNote("Copied."))}>
              Copy
            </Button>
          </div>
        </div>
      ) : null}
      {note ? <p className="text-ink-soft">{note}</p> : null}
      {rows.length ? (
        <ul className="grid gap-1">
          {rows.map((c) => (
            <li key={c.claim_id} className="flex flex-wrap items-center gap-2 text-ink-soft">
              <span className="text-ink">{c.status}</span>
              <span>{c.email ?? "no email"}</span>
              <span className="text-ink-faint">made {c.created_at?.slice(0, 10)}</span>
              {c.status === "open" ? (
                <button type="button" className="underline" disabled={busy}
                  onClick={() => void revokeListingClaim(c.claim_id).then(reload)}>
                  Cancel
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ListingEditor({
  vendorId,
  onClose,
  onChanged,
  claimRequestId,
}: {
  vendorId: string;
  onClose: () => void;
  onChanged: () => void;
  /** Opened from an owner's request: a claim link made here answers it. */
  claimRequestId?: string;
}) {
  const taxonomy = useTaxonomy();
  const [listing, setListing] = useState<Listing | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [categories, setCategories] = useState<TaxonomyCategory[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"delete" | null>(null);

  function load() {
    return getListing(vendorId).then((l) => {
      setListing(l);
      setForm(toForm(l));
      return l;
    });
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([getListing(vendorId), listVendorCategories()])
      .then(([l, tax]) => {
        if (cancelled) return;
        setListing(l);
        setForm(toForm(l));
        setCategories(tax.categories);
      })
      .catch((err) => !cancelled && setError(err instanceof ApiError ? err.message : "Couldn't open that listing."));
    return () => {
      cancelled = true;
    };
  }, [vendorId]);

  const api: PackageApi = useMemo(
    () => ({
      list: () => getListing(vendorId).then((l) => {
        setListing(l);
        return l.packages ?? [];
      }),
      create: (input) => createListingPackage(vendorId, input),
      update: updateListingPackage,
      remove: deleteListingPackage,
      media: false,
    }),
    [vendorId],
  );

  async function act(run: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await run();
      setNotice(done);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  if (!listing || !form) {
    return <p className="text-sm text-ink-faint">{error ?? "Loading…"}</p>;
  }
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const pending = changes(form, listing);
  const dirty = Object.keys(pending).length > 0;
  // ServicesManager wants a vendor; a listing has what it reads.
  const asVendor = {
    vendor_id: listing.vendor_id,
    user_id: "",
    business_name: listing.business_name,
    specialties: listing.specialties,
  } as unknown as VendorDetail;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" className="text-sm text-ink-faint underline" onClick={onClose}>
            ← All listings
          </button>
          <h2 className="serif mt-1 text-2xl text-ink">{listing.business_name}</h2>
          <p className="text-sm text-ink-faint">{listing.hidden ? "Hidden: clients can't see it" : "Live: clients can see it"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {listing.hidden ? (
            <Button disabled={busy} onClick={() => void act(() => approveListing(vendorId).then(load), "Approved: clients can see it now.")}>
              Approve
            </Button>
          ) : (
            <Button variant="ghost" disabled={busy}
              onClick={() => void act(() => updateListing(vendorId, { hidden: true }).then(load), "Hidden from clients.")}>
              Hide
            </Button>
          )}
          <Button variant="quiet" disabled={busy} onClick={() => setConfirm("delete")}>
            Delete
          </Button>
        </div>
      </div>

      {confirm === "delete" ? (
        <div className="rounded-xl bg-panel p-4 text-sm">
          <p className="text-ink">
            Delete {listing.business_name} and its packages? If a client has it in an event this is refused; hide it instead.
          </p>
          <div className="mt-3 flex gap-2">
            <Button disabled={busy} onClick={() => void act(() => deleteListing(vendorId).then(onClose), "Deleted.")}>
              Delete it
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Keep it</Button>
          </div>
        </div>
      ) : null}
      {notice ? <p className="text-sm text-ink-soft">{notice}</p> : null}
      {error ? <p className="text-sm text-maroon">{error}</p> : null}

      {listing.review_flags.length ? (
        <ul className="grid gap-1 rounded-xl border border-gold/40 bg-gold/5 p-4 text-sm text-ink">
          {listing.review_flags.map((f) => (
            <li key={f}>{flagLabel(f)}</li>
          ))}
        </ul>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Details">
          <Field label="Business name" value={form.business_name} onChange={set("business_name")} />
          <ServicePicker taxonomy={taxonomy} value={form.services} onChange={(services) => setForm({ ...form, services })} label="Services" />
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-ink-soft">About</span>
            <textarea rows={4} className="rounded-xl border border-card-edge bg-card px-3 py-2" value={form.bio} onChange={set("bio")} />
          </label>
          <div className="grid grid-cols-[1fr_5rem] gap-3">
            <Field label="Town" value={form.city} onChange={set("city")} hint="Any US town; its center becomes the pin if there's none" />
            <Field label="State" value={form.state} onChange={set("state")} maxLength={2} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Travels up to (miles)" inputMode="numeric" value={form.travel_radius_miles} onChange={set("travel_radius_miles")} />
            <label className="grid gap-1 text-sm">
              <span className="font-medium text-ink-soft">Metro</span>
              <select className="rounded-xl border border-card-edge bg-card px-3 py-2.5" value={form.metro} onChange={set("metro")}>
                <option value="">None</option>
                {METROS.map((m) => (
                  <option key={m.key} value={m.key}>{m.label}</option>
                ))}
              </select>
            </label>
          </div>
        </Card>

        <Card title="Pin" hint="Where search and suggestions measure distance from. Move it by typing new coordinates.">
          <PinMap latitude={listing.latitude} longitude={listing.longitude} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude" inputMode="decimal" value={form.latitude} onChange={set("latitude")} />
            <Field label="Longitude" inputMode="decimal" value={form.longitude} onChange={set("longitude")} />
          </div>
        </Card>

        <Card title="Contact" hint="Clients see the phone and email only once signed in.">
          <Field label="Phone" value={form.public_phone} onChange={set("public_phone")} />
          <Field label="Email" value={form.public_email} onChange={set("public_email")} />
          <Field label="Website" value={form.website_url} onChange={set("website_url")} />
          <Field label="Instagram" value={form.instagram_username} onChange={set("instagram_username")} />
        </Card>

        <Card title="Notes" hint="Only admins see this.">
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-ink-soft">Where the facts came from</span>
            <textarea rows={4} className="rounded-xl border border-card-edge bg-card px-3 py-2" value={form.admin_notes} onChange={set("admin_notes")} />
          </label>
          <Field label="Last checked" type="date" value={form.info_checked_on} onChange={set("info_checked_on")} />
          {listing.sources.length ? (
            <ul className="grid gap-1 text-sm">
              {listing.sources.map((s, i) => (
                <li key={i}>
                  <span className="text-ink-soft">{s.field}: </span>
                  <a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.url}</a>
                  {s.checked_on ? <span className="text-ink-faint"> ({s.checked_on})</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      </div>

      <div className="flex gap-2">
        <Button disabled={!dirty || busy} onClick={() => void act(() => updateListing(vendorId, pending).then(load), "Saved.")}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
        {dirty ? <Button variant="ghost" onClick={() => setForm(toForm(listing))}>Undo</Button> : null}
      </div>

      <Card title="Packages" hint="A package with a price from their site is published; the rest take the area's typical range.">
        <ServicesManager vendor={asVendor} categories={categories} initial={listing.packages ?? []} api={api} />
        <PriceSources packages={listing.packages ?? []} onChanged={() => void load()} />
      </Card>

      <Card title="Views and contacts" hint="Totals only. Contacts are clients revealing the number or opening their site.">
        <Stats vendorId={vendorId} />
      </Card>

      <Card title="Claim link" hint="For the owner to take the listing over. Check it's really them first, e.g. by calling the listed number.">
        <ClaimLinks vendorId={vendorId} requestId={claimRequestId} />
      </Card>
    </div>
  );
}
