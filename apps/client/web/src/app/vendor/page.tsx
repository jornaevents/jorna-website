"use client";

import { vendorName } from "@jorna/shared/lib/vendorName";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@jorna/shared/lib/api";
import { ESCROW_ENABLED } from "@jorna/shared/lib/flags";
import { getVendor, getVendorReviews, listServices } from "@/lib/jorna";
import {
  categoryLabel,
  priceUnitLabel,
  usableMedia,
  type Review,
  type ServiceItem,
  type VendorDetail,
} from "@/lib/types";
import { Card, LinkButton, Stars } from "@jorna/shared/components/ui";
import { ModerationMenu } from "@/components/ModerationMenu";
import { AskVendor } from "@/components/AskVendor";
import { InquiryButton } from "@/components/InquiryButton";
import { ContactPanel } from "@/components/ContactPanel";
import { OwnerRequestLink } from "@/components/OwnerRequestSheet";
import { isDirectory, priceNote } from "@/lib/listing";
import { useRecordView } from "@/lib/useRecordView";
import { VendorPageSkeleton } from "@/components/Skeletons";

function money(n: number) {
  return `$${Math.round(n).toLocaleString()}`;
}

function monthYear(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

const IconInstagram = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="size-4">
    <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
    <circle cx="12" cy="12" r="3.8" />
    <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
  </svg>
);

/** A rounded-square avatar for the storefront — photo, else serif monogram. */
function StorefrontAvatar({ src, name }: { src?: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={src}
        alt={name}
        onError={() => setFailed(true)}
        className="size-28 shrink-0 rounded-2xl object-cover ring-1 ring-card-edge"
      />
    );
  }
  return (
    <div className="grid size-28 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-panel to-ground-2 ring-1 ring-card-edge">
      <span className="serif text-5xl text-gold/80">{(name || "·").charAt(0).toUpperCase()}</span>
    </div>
  );
}

function StatTile({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="rounded-xl border border-card-edge bg-ground-2 px-3 py-2.5 text-center">
      <p className="serif text-lg leading-none text-ink">{value}</p>
      <p className="mt-1.5 text-[0.66rem] uppercase tracking-[0.14em] text-ink-faint">{label}</p>
    </div>
  );
}

function ServiceRow({
  service,
  vendorName,
  eventId,
  directory = false,
}: {
  service: ServiceItem;
  vendorName: string;
  eventId?: string;
  /** A directory listing takes no inquiry (backend DECISIONS #77). */
  directory?: boolean;
}) {
  const note = priceNote(service);
  const [photoFailed, setPhotoFailed] = useState(false);
  const unit = priceUnitLabel(service.price_unit);
  const first = usableMedia(service.media)[0];
  // A video's own file can't go in an <img> — show its poster frame instead.
  const photo =
    !photoFailed && (first ? (first.type === "video" ? first.thumbnail_url : first.url) : null);
  return (
    // The card itself is the link — a "stretched link" overlay covers the
    // whole thing (group-hover carries the name's old hover color along with
    // it) so a click anywhere on the panel opens the package, not just the
    // name. "Send an inquiry" sits above that overlay (relative z-10) so it still
    // opens its own form rather than being swallowed by the card's.
    <Card className="group relative overflow-hidden transition hover:border-gold/40">
      <Link
        href={`/service?id=${service.service_id}${eventId ? `&event=${encodeURIComponent(eventId)}` : ""}`}
        className="absolute inset-0 z-0"
        aria-label={service.name}
      />
      <div className="flex flex-col sm:flex-row">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            alt={service.name}
            loading="lazy"
            onError={() => setPhotoFailed(true)}
            className="h-40 w-full object-cover sm:h-auto sm:w-48"
          />
        ) : (
          <div className="grid h-24 w-full place-items-center bg-gradient-to-br from-panel to-ground-2 text-xs uppercase tracking-wide text-ink-faint sm:h-auto sm:w-48">
            {categoryLabel(service.subcategory || service.category || "")}
          </div>
        )}
        <div className="flex flex-1 flex-col p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {service.is_popular ? (
                <span className="mb-1 inline-block rounded-full bg-gold/15 px-2 py-0.5 text-[0.68rem] font-semibold text-gold">
                  Most popular
                </span>
              ) : null}
              <h3 className="serif text-lg text-ink transition group-hover:text-maroon dark:group-hover:text-gold">
                {service.name}
              </h3>
            </div>
            <div className="shrink-0 text-right">
              {note?.replaces ? (
                <p className="max-w-44 text-sm font-semibold text-ink">{note.text}</p>
              ) : (
                <p className="serif text-lg text-ink">{money(service.price)}</p>
              )}
              {unit && service.price_source !== "on_request" ? <p className="text-xs text-ink-faint">{unit}</p> : null}
              {note && !note.replaces ? <p className="text-xs text-ink-faint">{note.text}</p> : null}
            </div>
          </div>
          {/* This listing's own rating, not the vendor's. A vendor strong at one
              thing and weaker at another used to show the blended score on both
              rows, which told a client nothing about the one they were reading.
              Hidden until there's a review to average — an unreviewed listing
              reports 0, and five empty stars beside a real price reads as a bad
              vendor rather than a new listing. */}
          {service.num_reviews ? (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-faint">
              <Stars rating={service.rating} />
              <span>
                {service.rating?.toFixed(1)} · {service.num_reviews}{" "}
                {service.num_reviews === 1 ? "review" : "reviews"}
              </span>
            </p>
          ) : null}
          {service.description ? (
            <p className="mt-1.5 text-sm text-ink-soft">{service.description}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            {service.category ? (
              <span className="rounded-full border border-card-edge px-2.5 py-1 text-ink-faint">
                {categoryLabel(service.subcategory || service.category)}
              </span>
            ) : null}
            {service.experience ? (
              <span className="rounded-full border border-card-edge px-2.5 py-1 text-ink-faint">
                {service.experience}
              </span>
            ) : null}
            {/* The inquiry form with this package picked, as on its own page. */}
            {directory ? null : (
              <InquiryButton
                vendorId={service.vendor_id}
                vendorName={vendorName}
                variant="primary"
                label="Send an inquiry"
                prefill={{ serviceId: service.service_id }}
                eventId={eventId}
                className="relative z-10 ml-auto"
              />
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function VendorInner() {
  const params = useSearchParams();
  const vendorId = params.get("id");
  const eventId = params.get("event") ?? undefined;
  const { user } = useAuth();

  // What was loaded, and for which vendor: a different ?id= reads as
  // loading until its own answer arrives, with nothing to reset by hand.
  const [loaded, setLoaded] = useState<{
    id: string;
    vendor: VendorDetail | null;
    services: ServiceItem[];
    reviews: Review[];
    error: string | null;
  } | null>(null);
  useEffect(() => {
    if (!vendorId) return;
    let cancelled = false;
    Promise.all([
      getVendor(vendorId),
      listServices({ vendor_id: vendorId, limit: 50 }),
      // Reviews are a nice-to-have — don't fail the page if they error.
      getVendorReviews(vendorId).catch(() => ({ items: [] as Review[] })),
    ])
      .then(([v, s, r]) => {
        if (!cancelled) setLoaded({ id: vendorId, vendor: v, services: s.items, reviews: r.items, error: null });
      })
      .catch((err) => {
        if (cancelled) return;
        setLoaded({
          id: vendorId,
          vendor: null,
          services: [],
          reviews: [],
          error: err instanceof ApiError ? err.message : "Couldn't load this vendor.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [vendorId]);

  const current = loaded && loaded.id === vendorId ? loaded : null;
  const loading = Boolean(vendorId) && !current;
  const error = vendorId ? (current?.error ?? null) : "No vendor specified.";
  const vendor = current?.vendor ?? null;
  const services = current?.services ?? [];
  const reviews = current?.reviews ?? [];
  useRecordView(vendor?.vendor_id, { surface: "vendor_page", eventId });

  if (loading) return <VendorPageSkeleton />;

  if (error || !vendor) {
    return (
      <div className="py-20 text-center">
        <p className="text-ink-soft">{error ?? "Vendor not found."}</p>
        <LinkButton href="/marketplace" variant="ghost" className="mt-5">
          Back to marketplace
        </LinkButton>
      </div>
    );
  }

  const name = vendorName(vendor);
  // A vendor previewing "what clients see" on their own page shouldn't be
  // offered the client-side CTAs, or a way to report/block themselves.
  const isOwnVendor = user?.user_id === vendor.user_id;

  const tiles: { value: React.ReactNode; label: string }[] = [];
  if (vendor.rating) {
    tiles.push({
      value: (
        <span>
          <span className="text-gold">★</span> {vendor.rating.toFixed(1)}
        </span>
      ),
      label: "Rating",
    });
  }
  if (vendor.num_events) tiles.push({ value: vendor.num_events, label: "Events completed" });
  if (vendor.travel_radius_miles) {
    tiles.push({ value: `Up to ${vendor.travel_radius_miles} miles`, label: "Typical travel range" });
  }
  if (vendor.open_to_long_distance) {
    tiles.push({ value: "By request", label: "Long-distance travel" });
  }

  return (
    <div className="mx-auto w-[min(var(--container-wide),100%-2rem)] py-10">
      <Link href="/marketplace" className="text-sm text-ink-soft hover:text-ink">
        ← Back to marketplace
      </Link>

      {/* Hero */}
      <header className="mt-5 rounded-3xl border border-card-edge bg-gradient-to-br from-card to-panel p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <StorefrontAvatar src={vendor.pfp_url} name={name} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="serif text-4xl text-maroon dark:text-gold">{name}</h1>
              {vendor.category ? (
                <span className="rounded-full bg-gold/12 px-3 py-1 text-xs font-semibold text-maroon dark:text-gold">
                  {categoryLabel(vendor.subcategory || vendor.category)}
                </span>
              ) : null}
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-ink-soft">
              <Stars rating={vendor.rating} />
              {vendor.location ? <span>· {vendor.location}</span> : null}
              {vendor.num_events ? <span>· {vendor.num_events} events</span> : null}
            </p>
            {ESCROW_ENABLED && vendor.payment_method !== "manual" && vendor.stripe_ready === false ? (
              // Checkout already refuses to charge an unonboarded vendor, but
              // that only surfaces after a client has gotten a request all
              // the way to approved. Saying so here means finding out costs
              // nothing more than reading this page.
              <p className="mt-2 text-xs text-ink-faint">
                This vendor is still finishing payment setup — you can send a
                request now, but paying will need to wait until they&rsquo;re ready.
              </p>
            ) : null}
            {vendor.instagram_username ? (
              <a
                href={`https://instagram.com/${vendor.instagram_username.replace(/^@/, "")}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-gold hover:underline"
              >
                {IconInstagram}@{vendor.instagram_username.replace(/^@/, "")}
              </a>
            ) : null}
            {vendor.tags && vendor.tags.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {vendor.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded-full border border-card-edge px-2.5 py-0.5 text-xs text-ink-faint"
                  >
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {tiles.length > 0 ? (
          // Static class strings — Tailwind only generates what it sees literally.
          <div
            className={`mt-6 grid grid-cols-2 gap-3 ${
              tiles.length >= 4
                ? "sm:grid-cols-4"
                : tiles.length === 3
                  ? "sm:grid-cols-3"
                  : "sm:grid-cols-2"
            }`}
          >
            {tiles.map((t) => (
              <StatTile key={t.label} value={t.value} label={t.label} />
            ))}
          </div>
        ) : null}
      </header>

      {vendor.bio ? (
        <p className="mt-6 max-w-[70ch] leading-relaxed text-ink-soft">{vendor.bio}</p>
      ) : null}

      {/* Services */}
      <section className="mt-10">
        <h2 className="serif text-2xl text-ink">
          Packages{" "}
          {services.length > 0 ? (
            <span className="text-ink-faint">· {services.length}</span>
          ) : null}
        </h2>
        {services.length === 0 ? (
          <p className="mt-3 text-ink-soft">This vendor hasn&apos;t listed any packages yet.</p>
        ) : (
          <div className="mt-4 grid gap-3">
            {services.map((s) => (
              <ServiceRow
                key={s.service_id}
                service={s}
                vendorName={name || "this vendor"}
                eventId={eventId}
                directory={isDirectory(vendor)}
              />
            ))}
          </div>
        )}
        {isDirectory(vendor) && services.length > 0 ? (
          <p className="mt-3 text-sm text-ink-faint">
            Prices are from {name || "this vendor"}&apos;s website or typical for the area. Confirm with{" "}
            {name || "them"}.
          </p>
        ) : null}
      </section>

      {/* Reviews */}
      <section className="mt-10">
        <div className="flex items-baseline gap-3">
          <h2 className="serif text-2xl text-ink">Reviews</h2>
          {reviews.length > 0 && vendor.rating ? (
            // Said out loud, because each service row above now carries its own
            // rating and this average is a different one. Two numbers that
            // disagree are confusing; two numbers that say what they cover are
            // just informative.
            <span className="text-sm text-ink-soft">
              <Stars rating={vendor.rating} /> · {reviews.length}{" "}
              {reviews.length === 1 ? "review" : "reviews"} across all listings
            </span>
          ) : null}
        </div>
        {reviews.length === 0 ? (
          <p className="mt-3 text-ink-soft">No reviews yet.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {reviews.map((r) => (
              <Card key={r.review_id} className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <Stars rating={r.rating} />
                  {r.created_at ? (
                    <span className="text-xs text-ink-faint">{monthYear(r.created_at)}</span>
                  ) : null}
                </div>
                {r.comment ? (
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">{r.comment}</p>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </section>

      {!isOwnVendor ? (
        <>
          {isDirectory(vendor) ? (
            <div className="mt-12 rounded-2xl border border-card-edge bg-panel p-6 text-center">
              <ContactPanel vendor={vendor} vendorName={name || "This vendor"} surface="vendor_page" eventId={eventId} />
              <div className="mt-4">
                <OwnerRequestLink vendorId={vendor.vendor_id} vendorName={name || "this vendor"} />
              </div>
            </div>
          ) : (
            <div className="mt-12 rounded-2xl border border-card-edge bg-panel p-6 text-center">
              <p className="text-ink-soft">
                Share your plans with this vendor to ask about availability and pricing.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <InquiryButton vendorId={vendor.vendor_id} vendorName={name || "this vendor"} variant="primary" eventId={eventId} />
                {/* A message thread needs an account; signed out, the inquiry is the way in. */}
                {user ? <AskVendor vendorId={vendor.vendor_id} /> : null}
              </div>
            </div>
          )}

          <div className="mt-6">
            <ModerationMenu
              targetType="vendor"
              targetId={vendor.vendor_id}
              blockUserId={vendor.user_id}
              label={name || "this vendor"}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

export default function VendorPage() {
  return (
    <Suspense fallback={<VendorPageSkeleton />}>
      <VendorInner />
    </Suspense>
  );
}
