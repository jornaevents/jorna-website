"use client";

// Where Send inquiry and Message would be, for a directory listing (backend
// DECISIONS #77): the vendor isn't on Jorna yet, so the client reaches them
// directly. Website and Instagram are open to anyone; the phone and email
// need a sign-in, which is what lets Jorna count who reached out. The number
// and address stay on screen as text, since tel: and mailto: links don't
// open everywhere.

import { useState } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { Button } from "@jorna/shared/components/ui";
import { useAuth } from "@/lib/auth";
import { recordTap, revealContact, type ListingContactDetails } from "@/lib/jorna";
import { visitorId, type ContactSurface } from "@/lib/listing";
import { signInUrl } from "@/lib/vendorSite";
import type { VendorDetail } from "@/lib/types";

type Method = "call" | "text" | "email" | "website" | "instagram";

function currentPath(): string {
  if (typeof window === "undefined") return "/";
  // The app's own path, without its /client base.
  const { pathname, search } = window.location;
  return `${pathname.replace(/^\/client(?=\/|$)/, "") || "/"}${search}`;
}

const linkClass =
  "inline-flex items-center justify-center rounded-full border border-card-edge px-4 py-2 text-sm font-semibold text-ink transition hover:border-gold";

export function ContactPanel({
  vendor,
  vendorName,
  surface,
  eventId,
  serviceId,
  compact = false,
}: {
  vendor: Pick<VendorDetail, "vendor_id" | "website_url" | "instagram_username" | "contact_available">;
  vendorName: string;
  surface: ContactSurface;
  eventId?: string | null;
  serviceId?: string | null;
  /** Just the buttons, for a card or a row. */
  compact?: boolean;
}) {
  const { user } = useAuth();
  const [details, setDetails] = useState<ListingContactDetails | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const where = { event_id: eventId ?? null, service_id: serviceId ?? null, surface };
  const available = vendor.contact_available;
  const website = details?.website_url ?? vendor.website_url;
  const instagram = details?.instagram_username ?? vendor.instagram_username;
  const hasPrivate = available ? available.phone || available.email : true;

  const tap = (method: Method) => void recordTap(vendor.vendor_id, { ...where, method, visitor_id: visitorId() });

  async function reveal() {
    if (!user) {
      // One sign-in page for both sides, on the vendor site.
      window.location.assign(signInUrl(currentPath()));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setDetails(await revealContact(vendor.vendor_id, where));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't get their details. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const external = (
    <>
      {website ? (
        <a className={linkClass} href={website} target="_blank" rel="noreferrer" onClick={() => tap("website")}>
          Website
        </a>
      ) : null}
      {instagram ? (
        <a
          className={linkClass}
          href={`https://instagram.com/${instagram}`}
          target="_blank"
          rel="noreferrer"
          onClick={() => tap("instagram")}
        >
          Instagram
        </a>
      ) : null}
    </>
  );

  const revealed = details ? (
    <div className="grid gap-2 text-left">
      {details.phone ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="select-all font-semibold text-ink">{details.phone}</span>
          <a className={linkClass} href={`tel:${details.phone.replace(/[^\d+]/g, "")}`} onClick={() => tap("call")}>Call</a>
          <a className={linkClass} href={`sms:${details.phone.replace(/[^\d+]/g, "")}`} onClick={() => tap("text")}>Text</a>
        </div>
      ) : null}
      {details.email ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="select-all font-semibold text-ink">{details.email}</span>
          <a className={linkClass} href={`mailto:${details.email}`} onClick={() => tap("email")}>Email</a>
        </div>
      ) : null}
      {!details.phone && !details.email ? <p className="text-sm text-ink-faint">No phone or email listed.</p> : null}
    </div>
  ) : hasPrivate ? (
    <Button variant="primary" disabled={busy} onClick={() => void reveal()}>
      {busy ? "Getting their details…" : user ? "Show phone and email" : "Sign in to see phone and email"}
    </Button>
  ) : null;

  if (compact) {
    return (
      <div className="relative z-10 flex flex-wrap items-center gap-2">
        {revealed}
        {external}
        {error ? <p className="w-full text-xs text-maroon">{error}</p> : null}
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <p className="text-ink-soft">
        {vendorName} isn&apos;t taking inquiries on Jorna yet. Contact them directly.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {revealed}
        {external}
      </div>
      {error ? <p className="text-sm text-maroon">{error}</p> : null}
    </div>
  );
}
