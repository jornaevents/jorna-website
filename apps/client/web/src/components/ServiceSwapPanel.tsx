"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { listServices, removeBookingFromBundle } from "@/lib/jorna";
import {
  categoryLabel,
  priceUnitLabel,
  type BundleBooking,
  type ServiceItem,
} from "@/lib/types";
import { InquirySheet } from "@/components/InquiryButton";
import { Button, Card } from "@jorna/shared/components/ui";
import { useOverlay } from "@jorna/shared/components/useOverlay";
import { SkeletonBody, SkeletonRows } from "@/components/Skeletons";

function money(n: number) {
  return `$${Math.round(n).toLocaleString()}`;
}

/**
 * Swap one package in a plan for another in the same slot.
 *
 * Every booking starts from an inquiry (backend DECISIONS #54), so picking a
 * replacement doesn't book it: it opens the inquiry form for that package's
 * vendor, with the package picked and the slot's date, place and guest count
 * filled in. The old package comes out of the plan only once that inquiry has
 * gone, so closing the form leaves the plan as it was.
 */
export function ServiceSwapPanel({
  booking,
  bundleId,
  eventId,
  eventName,
  onClose,
  onSwapped,
}: {
  booking: BundleBooking;
  bundleId: string;
  /** The event the inquiry is about, so it lands in that event. */
  eventId?: string | null;
  eventName: string;
  onClose: () => void;
  onSwapped: (removedOld: boolean) => void;
}) {
  const [picked, setPicked] = useState<ServiceItem | null>(null);
  // Set once the inquiry has gone: whether the old package came out with it.
  const [sent, setSent] = useState<{ removed: boolean } | null>(null);
  const [candidates, setCandidates] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useOverlay<HTMLDivElement>(!picked, onClose);

  useEffect(() => {
    let cancelled = false;
    // Narrow by subcategory when the slot has one, so a DJ slot never lists a
    // dhol player (both are music_entertainment).
    listServices({
      category: booking.service_category ?? undefined,
      subcategory: booking.service_subcategory ?? undefined,
      limit: 50,
    })
      .then((res) => {
        if (cancelled) return;
        // Drop the service already in this slot — re-booking it would hit the
        // duplicate guard rather than swap anything.
        setCandidates(
          res.items.filter(
            (s) =>
              !(s.vendor_id === booking.vendor_id && s.name === booking.service_name),
          ),
        );
      })
      .catch((err) =>
        !cancelled &&
        setError(err instanceof ApiError ? err.message : "Couldn't load alternatives."),
      )
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [booking]);

  // The inquiry is out. The form stays open on its "sent" note; closing it
  // then closes the swap too. A signed contract stays as the record of what was
  // agreed, under "Not going ahead": the server refuses to delete one,
  // including one only the client has signed so far (backend DECISIONS #34).
  async function inquirySent() {
    let removed = false;
    if (!booking.signed_at && !booking.client_signed_at) {
      try {
        await removeBookingFromBundle(bundleId, booking.booking_id);
        removed = true;
      } catch {
        // The inquiry went; the old package staying put is the lesser problem,
        // and the plan still offers Remove on it.
      }
    }
    setSent({ removed });
  }

  if (picked) {
    return (
      <InquirySheet
        vendorId={picked.vendor_id}
        vendorName={picked.vendor_name || "the vendor"}
        eventId={eventId}
        prefill={{
          date: booking.date_iso,
          eventType: eventName,
          city: booking.location,
          guests: booking.guest_count,
          serviceId: picked.service_id,
          packageName: picked.name,
        }}
        onSent={() => void inquirySent()}
        onClose={() => (sent ? onSwapped(sent.removed) : setPicked(null))}
      />
    );
  }

  const slot = booking.service_subcategory || booking.service_category;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label="Swap this package"
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 outline-none sm:items-center sm:p-4"
    >
      <Card className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-b-none sm:rounded-b-2xl">
        <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-line-soft bg-card p-4">
          <div>
            <h2 className="serif text-xl text-ink">Swap this package</h2>
            <p className="mt-0.5 text-xs text-ink-faint">
              {slot ? categoryLabel(slot) : "Same slot"} · pick one to send its vendor
              an inquiry. This package leaves your plan once it&apos;s sent.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-sm text-ink-faint hover:text-ink"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="p-4">
          {error ? (
            <p className="mb-3 rounded-lg bg-maroon/10 px-3 py-2 text-sm text-maroon dark:text-gold">
              {error}
            </p>
          ) : null}

          {loading ? (
            <SkeletonBody label="Loading alternatives…">
              <SkeletonRows rows={3} />
            </SkeletonBody>
          ) : candidates.length === 0 ? (
            <p className="py-8 text-center text-ink-soft">
              No other {slot ? categoryLabel(slot) : "packages"} available right now.
            </p>
          ) : (
            <div className="grid gap-2">
              {candidates.map((s) => {
                const unit = priceUnitLabel(s.price_unit);
                return (
                  <div
                    key={s.service_id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-card-edge bg-panel p-3"
                  >
                    <div className="min-w-0">
                      {/* A new tab on purpose: this picker is a modal over the
                          bundle, and navigating in place would close it and
                          lose the swap the client came here to make. */}
                      <a
                        href={`/service?id=${s.service_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate text-sm font-semibold text-ink transition hover:text-maroon dark:hover:text-gold"
                      >
                        {s.name}
                      </a>
                      <p className="truncate text-xs text-ink-faint">
                        {s.vendor_name}
                        {/* This list compares listings, so the listing's own
                            rating is the one that answers the question. Fall
                            back to the vendor's only when this listing has no
                            reviews of its own, and say which it is — an
                            unlabelled star that silently switches between the
                            two is worse than either. */}
                        {s.num_reviews && s.rating
                          ? ` · ★ ${s.rating.toFixed(1)} (${s.num_reviews})`
                          : s.vendor_rating
                            ? ` · vendor ★ ${s.vendor_rating.toFixed(1)}`
                            : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold text-ink">{money(s.price)}</p>
                      {unit ? <p className="text-[0.65rem] text-ink-faint">{unit}</p> : null}
                      <Button
                        size="md"
                        className="mt-1"
                        onClick={() => setPicked(s)}
                      >
                        Send inquiry
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
