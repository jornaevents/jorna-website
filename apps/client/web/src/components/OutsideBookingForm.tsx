"use client";

// A vendor the client booked outside Jorna (backend DECISIONS #77): a
// directory listing they reached directly, or one Jorna doesn't list at all.
// It sits on the event board as Booked and counts toward the budget, so the
// plan stays whole even when the booking happened by phone.

import { useId, useState } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { Button } from "@jorna/shared/components/ui";
import { addOutsideBooking, updateOutsideBooking } from "@/lib/jorna";

const input = "rounded-xl border border-line bg-ground-2 p-3 text-ink";

function dollarsToCents(text: string): number | null | "bad" {
  const clean = text.replace(/[$,\s]/g, "");
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : "bad";
}

export function OutsideBookingForm({
  eventId,
  category,
  vendorId,
  existing,
  onSaved,
  onCancel,
}: {
  eventId: string;
  /** The service slot it fills. */
  category: string;
  /** A directory listing; without it the client names the vendor. */
  vendorId?: string | null;
  /** Editing one already marked. */
  existing?: { id: string; priceCents: number | null; note: string | null };
  onSaved: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [price, setPrice] = useState(existing?.priceCents != null ? String(existing.priceCents / 100) : "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const needsName = !vendorId && !existing;

  async function save() {
    const cents = dollarsToCents(price);
    if (cents === "bad") {
      setError("Enter the price as a number, like 2500.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (existing) {
        await updateOutsideBooking(eventId, existing.id, { price_cents: cents, note: note.trim() || null });
      } else {
        await addOutsideBooking(eventId, {
          vendor_id: vendorId ?? null,
          vendor_name: vendorId ? null : name.trim(),
          service_key: category,
          price_cents: cents,
          note: note.trim() || null,
        });
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save that. Try again.");
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {needsName ? (
        <div className="grid gap-1">
          <label htmlFor={`${id}-name`} className="text-sm font-semibold text-ink">Vendor name</label>
          <input id={`${id}-name`} className={input} value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} />
        </div>
      ) : null}
      <div className="grid gap-1">
        <label htmlFor={`${id}-price`} className="text-sm font-semibold text-ink">Price agreed (optional)</label>
        <input id={`${id}-price`} className={input} inputMode="decimal" placeholder="$" value={price} onChange={(e) => setPrice(e.target.value)} />
        <p className="text-xs text-ink-soft">Counts toward your budget.</p>
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${id}-note`} className="text-sm font-semibold text-ink">Note (optional)</label>
        <textarea id={`${id}-note`} rows={2} className={input} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error ? <p role="alert" className="text-sm text-maroon dark:text-gold">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="md" disabled={busy || (needsName && !name.trim())}>
          {busy ? "Saving…" : existing ? "Save" : "Mark as booked"}
        </Button>
        <Button type="button" size="md" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
