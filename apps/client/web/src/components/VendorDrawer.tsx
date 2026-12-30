"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { DateField } from "@jorna/shared/components/DateField";
import { Button, LinkButton } from "@jorna/shared/components/ui";
import { Drawer } from "@/components/Drawer";
import { PaymentSchedule } from "@/components/PaymentSchedule";
import { ServiceSwapPanel } from "@/components/ServiceSwapPanel";
import { ContactPanel } from "@/components/ContactPanel";
import { OutsideBookingForm } from "@/components/OutsideBookingForm";
import { cancelBooking, removeOutsideBooking, getBundle, getMyBooking, markContractDepositSent, markInstallmentSent, openBookingThread, proposeDetail, removeBookingFromBundle, sendConversationMessage } from "@/lib/jorna";
import { centsMoney, contractInChatPath, paymentRows, shortDate, utcToday } from "@/lib/contract";
import { EVENT_STAGES, eventVendorAction, eventVendorCategory, eventVendorPrice } from "@/lib/eventVendors";
import type { BundleBooking, EventVendor, Installment } from "@/lib/types";

export function VendorDrawer({ row, eventId, onClose, onChanged, onInquire }: {
  row: EventVendor;
  /** The event this drawer is in, for the inquiry a package swap sends. */
  eventId: string;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
  onInquire: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<"date" | "remove" | "booked" | null>(null);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [swap, setSwap] = useState<{ booking: BundleBooking; eventName: string; bundleId: string } | null>(null);
  const vendor = row.vendor_name ?? "Vendor";
  const action = row.next_action;
  const current = EVENT_STAGES.findIndex(({ key }) => key === row.stage);
  const contractPath = row.booking_id && row.contract_status ? contractInChatPath(row.booking_id) : null;
  const chatPath = row.conversation_id ? `/messages?c=${encodeURIComponent(row.conversation_id)}` : null;
  const pick = row.source === "plan_pick" && row.bundle_id && row.plan_booking_id
    ? { bundleId: row.bundle_id, bookingId: row.plan_booking_id } : null;
  const manualBooking = row.stage === "booked" && row.booking_id && row.payment_methods !== null ? row.booking_id : null;
  const schedule = paymentRows(row);
  // What the client has already sent, shown before they cancel.
  const sentCents = (row.payment_schedule ?? [])
    .filter((item) => item.marked_paid_at || item.confirmed_at)
    .reduce((sum, item) => sum + item.amount_cents, 0);
  const legacyDeposit = action?.kind === "pay" && !action.installment_id ? action : null;
  // Directory listings and vendors booked elsewhere have no contract or
  // payments on Jorna (backend DECISIONS #77).
  const outside = row.source === "outside" && row.outside_booking_id ? row.outside_booking_id : null;
  const directory = row.listing_type === "directory" || row.listing_type === "outside";

  async function run(key: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice("");
    try {
      await work();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't complete that action. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function mark(installment?: Installment) {
    if (!row.booking_id) return;
    const { contract_token: token } = await getMyBooking(row.booking_id);
    if (!token) throw new Error("Missing contract");
    if (installment) await markInstallmentSent(token, installment.id);
    else await markContractDepositSent(token);
    await onChanged();
  }

  async function thread() {
    if (row.conversation_id) return row.conversation_id;
    if (!row.booking_id) throw new Error("Missing booking");
    return (await openBookingThread(row.booking_id)).conversation_id;
  }

  if (swap) {
    return <ServiceSwapPanel {...swap} eventId={eventId} onClose={() => setSwap(null)} onSwapped={() => { onClose(); void onChanged(); }} />;
  }

  return (
    <Drawer label={vendor} onClose={onClose}>
      <p className="eyebrow">{eventVendorCategory(row.category)}</p>
      <h2 className="mt-2 font-serif text-2xl font-bold tracking-[-0.02em] text-ink">{vendor}</h2>
      <div className="mt-3 flex items-baseline justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 text-sm">
        <span className="text-ink-soft">{row.service_name ?? "Event services"}</span>
        <strong className="text-ink">{eventVendorPrice(row)}</strong>
      </div>

      <ol aria-label="Progress" className="mt-5 grid grid-cols-3 gap-2">
        {EVENT_STAGES.map(({ label }, index) => (
          <li key={label} aria-current={index === current ? "step" : undefined}
            className={`grid justify-items-center gap-1 text-center text-xs ${index <= current ? "text-ink" : "text-ink-faint"}`}>
            <span className={`grid size-7 place-items-center rounded-full font-bold ${
              index < current ? "bg-green text-white" : index === current ? "bg-maroon text-white" : "border border-line"
            }`} aria-hidden="true">{index < current ? "✓" : index + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      <section aria-label="Where it stands" className="mt-5 rounded-xl border border-line bg-card p-4">
        <h3 className="eyebrow">Where it stands</h3>
        {action ? (
          <>
            <p className="mt-2 text-sm font-semibold text-ink">{eventVendorAction(row, action).title}</p>
            <div className="mt-3">
              {action.kind === "send_inquiry" ? <Button onClick={onInquire}>Send inquiry</Button> : null}
              {action.kind === "contact" ? (
                <ContactPanel compact vendor={{ vendor_id: action.vendor_id }} vendorName={vendor} surface="event_board"
                  eventId={eventId} serviceId={row.service_id} />
              ) : null}
              {action.kind === "reply" ? <LinkButton href={`/messages?c=${encodeURIComponent(action.conversation_id)}`}>Reply</LinkButton> : null}
              {action.kind === "review_contract" || action.kind === "review_changes" ? (
                <LinkButton href={contractInChatPath(action.booking_id)}>{eventVendorAction(row, action).label}</LinkButton>
              ) : null}
              {action.kind === "pay" ? (
                <a href="#vendor-payments" className="text-sm font-semibold text-gold hover:underline">See payment details</a>
              ) : null}
            </div>
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">{
            outside ? "You booked this vendor outside Jorna."
              : row.stage === "booked" ? "This vendor is booked for your event."
              : row.contract_status === "awaiting_vendor" ? "You signed. Your vendor still needs to sign."
              : row.contract_status === "expired" ? "The offer expired. Ask your vendor to resend it."
              : row.stage === "negotiation" ? "Waiting on your vendor."
              : "Your vendor has your inquiry."
          }</p>
        )}
      </section>

      {outside && row.note ? <p className="mt-4 whitespace-pre-line rounded-xl bg-panel p-3 text-sm text-ink-soft">{row.note}</p> : null}
      {directory && !outside && row.vendor_id ? (
        panel === "booked" ? (
          <div className="mt-4 rounded-xl border border-line bg-card p-4">
            <h3 className="text-sm font-bold text-ink">Mark {vendor} as booked</h3>
            <p className="mt-1 text-xs text-ink-soft">For a vendor you booked directly. It moves to Booked and counts toward your budget.</p>
            <div className="mt-3">
              <OutsideBookingForm eventId={eventId} category={row.category} vendorId={row.vendor_id}
                onCancel={() => setPanel(null)} onSaved={async () => { onClose(); await onChanged(); }} />
            </div>
          </div>
        ) : (
          <Button className="mt-4" size="md" variant="ghost" onClick={() => setPanel("booked")}>Mark as booked</Button>
        )
      ) : null}
      {outside ? (
        panel === "booked" ? (
          <div className="mt-4 rounded-xl border border-line bg-card p-4">
            <OutsideBookingForm eventId={eventId} category={row.category}
              existing={{ id: outside, priceCents: row.price.amount_cents, note: row.note ?? null }}
              onCancel={() => setPanel(null)} onSaved={async () => { onClose(); await onChanged(); }} />
          </div>
        ) : panel === "remove" ? (
          <div className="mt-4 grid gap-2 rounded-xl bg-panel p-3 text-sm">
            <p>Take {vendor} off this event? Nothing is sent to them.</p>
            <div className="flex gap-2">
              <Button size="md" disabled={Boolean(busy)} onClick={() => void run("remove", async () => {
                await removeOutsideBooking(eventId, outside);
                onClose();
                await onChanged();
              })}>Remove</Button>
              <Button size="md" variant="ghost" onClick={() => setPanel(null)}>Keep</Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-3 text-sm font-semibold">
            <button type="button" className="text-gold hover:underline" onClick={() => setPanel("booked")}>Edit price or note</button>
            <button type="button" className="text-maroon hover:underline dark:text-gold" onClick={() => setPanel("remove")}>Remove from event</button>
          </div>
        )
      ) : null}
      {contractPath ? <Link href={contractPath} className="mt-4 inline-block text-sm font-semibold text-gold hover:underline">View contract</Link> : null}
      {directory ? null : <section id="vendor-payments" aria-label="Payment schedule" className="mt-5">
        <h3 className="text-sm font-bold text-ink">Payment schedule</h3>
        {schedule.length ? (
          <div className="mt-2">
            <PaymentSchedule rows={schedule} vendorName={vendor} busyId={busy} onMark={(item) => void run(item.id, () => mark(item))} />
          </div>
        ) : row.payment_schedule?.length ? (
          <ul className="mt-2 grid gap-2">
            {row.payment_schedule.map((item) => (
              <li key={item.id} className="flex justify-between gap-3 rounded-lg bg-panel px-3 py-2 text-sm">
                <span>{item.label}<span className="block text-xs text-ink-soft">{item.due_on ? shortDate(item.due_on) : "Due when signed"}</span></span>
                <strong>{centsMoney(item.amount_cents)}</strong>
              </li>
            ))}
          </ul>
        ) : legacyDeposit ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel p-3 text-sm">
            <p>Deposit · {centsMoney(legacyDeposit.amount_cents)}</p>
            <Button disabled={Boolean(busy)} size="md" onClick={() => void run("deposit", () => mark())}>I sent this</Button>
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">{row.signed_at ? "No installments are listed. See the contract for payment terms." : "Payment starts once both sides sign."}</p>
        )}
        {row.payment_methods?.venmo || row.payment_methods?.zelle ? (
          <dl className="mt-3 grid gap-2 text-sm">
            {row.payment_methods.venmo ? <div className="flex justify-between gap-3"><dt>Venmo</dt><dd className="break-all font-semibold">{row.payment_methods.venmo}</dd></div> : null}
            {row.payment_methods.zelle ? <div className="flex justify-between gap-3"><dt>Zelle</dt><dd className="break-all font-semibold">{row.payment_methods.zelle}</dd></div> : null}
          </dl>
        ) : null}
      </section>}

      <div className="mt-6 grid gap-2 border-t border-line pt-4 text-left text-sm font-semibold">
        {chatPath ? <Link href={chatPath} className="text-gold hover:underline">Open chat</Link> :
          !pick && row.booking_id ? (
            <button type="button" disabled={Boolean(busy)} className="text-left text-gold hover:underline"
              onClick={() => void run("chat", async () => router.push(`/messages?c=${encodeURIComponent(await thread())}`))}>Open chat</button>
          ) : null}
        {!pick && (chatPath || row.booking_id) ? (
          <button type="button" className="text-left text-gold hover:underline" onClick={() => setPanel(panel === "date" ? null : "date")}>Request a date change</button>
        ) : null}
        {pick ? (
          <button type="button" disabled={Boolean(busy)} className="text-left text-gold hover:underline" onClick={() => void run("swap", async () => {
            const bundle = await getBundle(pick.bundleId);
            const booking = bundle.bookings?.find((item) => item.booking_id === pick.bookingId);
            if (!booking) throw new Error("Missing booking");
            setSwap({ booking, bundleId: pick.bundleId, eventName: bundle.event_name || bundle.name });
          })}>Swap package</button>
        ) : null}
        {pick || manualBooking ? (
          <button type="button" className="text-left text-maroon hover:underline dark:text-gold" onClick={() => setPanel(panel === "remove" ? null : "remove")}>
            {pick ? "Remove from event" : "Cancel booking"}
          </button>
        ) : null}
      </div>

      {panel === "date" ? (
        <form className="mt-3 grid gap-2 rounded-xl bg-panel p-3" onSubmit={(event) => {
          event.preventDefault();
          if (!date) return;
          void run("date", async () => {
            await proposeDetail(await thread(), "date", date);
            setPanel(null);
            setNotice("Date-change request sent in chat.");
            setDate("");
            onChanged();
          });
        }}>
          <DateField label="Proposed date" min={utcToday()} value={date} onChange={setDate} />
          <p className="text-xs text-ink-soft">Your vendor can answer the proposal in chat. An existing booking keeps its date until the agreement is updated.</p>
          <Button type="submit" disabled={!date || Boolean(busy)} size="md">Send date-change request</Button>
        </form>
      ) : null}
      {panel === "remove" && pick ? (
        <div className="mt-3 grid gap-2 rounded-xl bg-panel p-3 text-sm">
          <p>Remove this package from the event?</p>
          <Button size="md" disabled={Boolean(busy)} onClick={() => void run("remove", async () => {
            await removeBookingFromBundle(pick.bundleId, pick.bookingId);
            onClose();
            onChanged();
          })}>Confirm removal</Button>
        </div>
      ) : null}
      {panel === "remove" && !pick && manualBooking ? (
        <form className="mt-3 grid gap-2 rounded-xl bg-panel p-3 text-sm" onSubmit={(event) => {
          event.preventDefault();
          const why = reason.trim();
          if (!why) return;
          void run("remove", async () => {
            // The vendor hears why in your chat before the booking is cancelled.
            await sendConversationMessage(await thread(), `I'm cancelling this booking. Reason: ${why}`);
            await cancelBooking(manualBooking);
            onClose();
            onChanged();
          });
        }}>
          <p className="font-semibold text-ink">Cancel your booking with {vendor}?</p>
          <p className="text-ink-soft">
            Your signed contract&apos;s cancellation terms still apply
            {contractPath ? <> — <Link href={contractPath} className="font-semibold text-gold hover:underline">read them</Link></> : null}.
            {sentCents > 0 ? <> You&apos;ve marked {centsMoney(sentCents)} as sent; any refund is settled with your vendor.</> : <> Any direct payments are settled with your vendor.</>}
          </p>
          <p className="text-ink-soft">
            Consider agreeing it with them first
            {chatPath ? <> in <Link href={chatPath} className="font-semibold text-gold hover:underline">your chat</Link></> : " in your chat"}.
          </p>
          <label className="grid gap-1">
            <span className="text-xs font-semibold text-ink-soft">Reason (sent to your vendor)</span>
            <textarea required rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)}
              className="rounded-lg border border-line bg-card px-3 py-2 text-sm" />
          </label>
          <Button type="submit" size="md" disabled={!reason.trim() || Boolean(busy)}>Confirm cancellation</Button>
        </form>
      ) : null}
      {notice ? <p role="status" className="mt-3 text-sm text-green">{notice}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-maroon dark:text-gold">{error}</p> : null}
    </Drawer>
  );
}
