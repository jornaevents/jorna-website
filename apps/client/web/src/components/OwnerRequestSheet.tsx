"use client";

// "Is this your business?" on a directory listing (backend DECISIONS #77):
// its owner asks to claim it or take it down, and Jorna follows up. Claiming
// itself comes later; this only makes sure removal requests work from day one.

import { useState } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { Button, Card, Field } from "@jorna/shared/components/ui";
import { useOverlay } from "@jorna/shared/components/useOverlay";
import { sendOwnerRequest } from "@/lib/jorna";

export function OwnerRequestLink({ vendorId, vendorName }: { vendorId: string; vendorName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-sm text-ink-faint underline hover:text-ink" onClick={() => setOpen(true)}>
        Is this your business?
      </button>
      {open ? <OwnerRequestSheet vendorId={vendorId} vendorName={vendorName} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function OwnerRequestSheet({ vendorId, vendorName, onClose }: { vendorId: string; vendorName: string; onClose: () => void }) {
  const panelRef = useOverlay<HTMLDivElement>(true, onClose);
  const [form, setForm] = useState({ name: "", email: "", phone: "", message: "", website: "" });
  const [action, setAction] = useState<"claim" | "remove">("claim");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await sendOwnerRequest(vendorId, {
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || null,
        action,
        message: form.message.trim() || null,
        website: form.website,
      });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't send. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label="Is this your business?"
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 text-left outline-none sm:items-center sm:p-4"
    >
      <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-b-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="serif text-xl text-ink">Is {vendorName} your business?</h2>
            <p className="mt-0.5 text-sm text-ink-faint">
              Jorna lists businesses from public information. Tell us who you are and we&apos;ll be in touch.
            </p>
          </div>
          <button onClick={onClose} className="text-sm text-ink-faint hover:text-ink" aria-label="Close">✕</button>
        </div>
        {sent ? (
          <div className="mt-5 grid gap-3">
            <p className="text-ink">Thanks. Jorna will be in touch at {form.email}.</p>
            <div><Button onClick={onClose}>Done</Button></div>
          </div>
        ) : (
          <form
            className="mt-5 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Field label="Your name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Field label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Field label="Phone (optional)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <fieldset className="grid gap-2 text-sm">
              <legend className="mb-1 font-medium text-ink-soft">What would you like?</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name="action" checked={action === "claim"} onChange={() => setAction("claim")} />
                Claim it: I want to manage this listing
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="action" checked={action === "remove"} onChange={() => setAction("remove")} />
                Remove it from Jorna
              </label>
            </fieldset>
            <label className="grid gap-1 text-sm">
              <span className="font-medium text-ink-soft">Message (optional)</span>
              <textarea rows={3} className="rounded-xl border border-card-edge bg-card px-3 py-2" value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })} />
            </label>
            {/* Hidden from people; only a bot fills it in. */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden"
              value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            {error ? <p className="text-sm text-maroon">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || !form.name.trim() || !form.email.trim()}>
                {busy ? "Sending…" : "Send"}
              </Button>
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
