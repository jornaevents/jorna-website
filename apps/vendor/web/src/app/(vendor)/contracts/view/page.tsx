"use client";

// One contract, from the vendor's side: what it says, where each payment
// stands, what happened when, and what can be done next — send or resend,
// edit, void, confirm a payment arrived.
//
// /contracts/view?id=… rather than /contracts/[id]: the site is a static
// export, so a page per contract can't be generated ahead of time.

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@jorna/shared/lib/api";
import {
  confirmInstallment,
  markPaymentNotReceived,
  countersignContract,
  countersignDocument,
  declineContractSignature,
  declineDocumentSignature,
  getContractNegotiation,
  getContractProposals,
  sendContract,
  sendDocument,
  voidContract,
  voidDocument,
} from "@/lib/jorna";
import { KIND_LABEL, documentStatus } from "@/lib/attachedDocuments";
import { contractById, contractDocuments, myConversations, myLeads, myVendor } from "@/lib/vendorData";
import { useDataVersion } from "@/lib/dataCache";
import { ContractViewSkeleton } from "@/components/vendor/ContractSkeletons";
import { downloadContractPdf, downloadDocumentPdf } from "@/lib/download";
import { vendorName } from "@jorna/shared/lib/vendorName";
import { describeDue, describeWhen, fromContract, money } from "@jorna/shared/lib/contractDraft";
import { ContractPaper } from "@jorna/shared/components/negotiation/ContractPaper";
import {
  sendNotice,
  guestBookingPreviewLink,
  guestDocumentLink,
  guestDocumentPreviewLink,
} from "@/lib/contractLink";
import { describeEvent, isActivityWarning, prettyDate, visibleEvents } from "@/lib/contractTimeline";
import { contractActions, contractChangesHref } from "@/lib/contractActions";
import { contractNextStep, installmentToConfirm } from "@/lib/contractNextStep";
import { display, waitingOn } from "@jorna/shared/lib/fieldNegotiation";
import { changedValues } from "@jorna/shared/lib/negotiation";
import type { AttachedDocument, Contract, Installment, VendorDetail } from "@/lib/types";
import { CountersignPanel } from "@/components/vendor/CountersignPanel";
import { Button, Card, LinkButton } from "@jorna/shared/components/ui";
import { ActionMenu, actionMenuItemClass } from "@/components/vendor/ActionMenu";
import { StatusPill, type Tone } from "@/components/vendor/ui";

type ContractStatus = NonNullable<Contract["contract_status"]>;

const STATUS: Record<ContractStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "grey" },
  sent: { label: "Sent", tone: "amber" },
  viewed: { label: "Opened", tone: "amber" },
  awaiting_vendor: { label: "Your signature needed", tone: "amber" },
  expired: { label: "Expired", tone: "grey" },
  signed: { label: "Signed", tone: "green" },
  declined: { label: "Declined", tone: "red" },
  voided: { label: "Voided", tone: "grey" },
};

type ContractActions = {
  c: Contract;
  busy: string | null;
  act: (key: string, fn: () => Promise<unknown>) => Promise<void>;
};

function ChangeSummary({ c, client, fieldCount }: { c: Contract; client: string; fieldCount: number | null }) {
  const [summary, setSummary] = useState<{ contract: Contract; text: string; count: number | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      let details: string[];
      let count = fieldCount;
      if (fieldCount !== null) {
        const negotiation = await getContractNegotiation(c.booking_id);
        details = waitingOn(negotiation.fields, "vendor").map((field) =>
          `${field.label}: ${display(field.key, field.proposed)}`,
        );
      } else {
        const { open_proposal: proposal } = await getContractProposals(c.booking_id);
        if (!proposal) return;
        details = changedValues(fromContract(c), fromContract({ ...c, ...proposal.proposed })).map((field) => field.label);
        count = details.length || null;
        if (!details.length && proposal.message?.trim()) details = [proposal.message.trim()];
      }
      const labels = [...new Set(details.filter(Boolean))];
      const text = labels.slice(0, 3).join(" · ") + (labels.length > 3 ? ` · +${labels.length - 3} more` : "");
      if (!cancelled) setSummary({ contract: c, text, count });
    }

    // The negotiation page remains available if the optional preview can't load.
    void load().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [c, fieldCount]);

  const current = summary?.contract === c ? summary : null;
  const count = fieldCount ?? current?.count;
  return (
    <>
      <p className="font-semibold text-ink">{client} asked for {count ? `${count} ${count === 1 ? "change" : "changes"}` : "changes"}.</p>
      {current?.text ? <p className="line-clamp-2 break-words text-sm text-ink-soft">{current.text}</p> : null}
    </>
  );
}

function closedContractMessage(c: Contract, status: "declined" | "voided", client: string) {
  const events = (c.timeline ?? []).filter((event) =>
    event.kind === status || event.kind === "signature_declined",
  );
  const event = events.reduce<(typeof events)[number] | undefined>((latest, current) =>
    !latest || Date.parse(current.at) >= Date.parse(latest.at) ? current : latest, undefined);
  const actor = event?.actor;
  const action = status === "voided" ? "voided the contract" : "declined the contract";
  const message = actor === "vendor" ? `You ${action}` : actor === "client" ? `${client} ${action}` : status === "voided" ? "Contract voided" : "Contract declined";
  const date = event?.at || (status === "voided" ? c.voided_at : c.declined_at);
  const reason = (typeof event?.detail?.reason === "string" && event.detail.reason)
    || (status === "declined" ? c.decline_reason : null);
  return `${message}${date ? ` on ${prettyDate(date)}` : ""}.${reason ? ` “${reason}”` : ""}`;
}

function NextStepCard({
  c, busy, act, step, client, chatHref, startHref, editHref, canVoid, onDone, onSend, more,
}: ContractActions & {
  step: ReturnType<typeof contractNextStep>;
  client: string;
  chatHref: string | null;
  startHref: string | null;
  editHref: string | null;
  canVoid: boolean;
  more: ReactNode;
  onDone: (message: string) => void;
  onSend: (holdDays?: number) => Promise<void>;
}) {
  const [mode, setMode] = useState<"idle" | "resend" | "void">("idle");
  const [holdDays, setHoldDays] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const { state, primary, secondary, waiting, outstanding } = step;
  const scheduleSize = c.payment_schedule?.length ?? 0;
  const target = installmentToConfirm(scheduleSize, outstanding, paymentId);

  let message: string | undefined;
  switch (state) {
    case "draft":
      message = "Not sent yet";
      break;
    case "sent":
    case "viewed":
      message = `Waiting for ${client} to sign.${c.hold_expires_at ? ` The hold expires on ${prettyDate(c.hold_expires_at)}.` : ""}`;
      break;
    case "signed":
      message = "Booked";
      break;
    case "expired":
      message = `The hold ran out${c.hold_expires_at ? ` on ${prettyDate(c.hold_expires_at)}` : ""}.`;
      break;
    case "declined":
    case "voided":
      message = closedContractMessage(c, state, client);
      break;
  }

  return (
    <Card className="grid gap-3 p-5">
      <h2 className="serif text-lg text-ink">Next step</h2>
      {message ? <p className="font-semibold text-ink">{message}</p> : null}
      {state === "changes" ? <ChangeSummary c={c} client={client} fieldCount={c.negotiation && waiting ? waiting : null} /> : null}
      {state === "signed" ? (
        <>
          {c.vendor_signer_name && c.signed_at ? (
            <p className="text-sm text-ink-soft">
              Signed by {c.signer_name || client}
              {c.client_signed_at ? ` on ${prettyDate(c.client_signed_at)}` : ""} and by you ({c.vendor_signer_name}) on{" "}
              {prettyDate(c.vendor_signed_at ?? c.signed_at)}.
            </p>
          ) : null}
          {c.payment_schedule?.length ? (
            <p className="text-sm text-ink-soft">
              {outstanding.length === 0
                ? "All payments received."
                : outstanding.length === 1
                  ? `${outstanding[0].label} · ${money(outstanding[0].amount_cents)} · ${describeDue(outstanding[0])} · ${installmentState(outstanding[0]).text}`
                  : `${outstanding.length} payments outstanding · ${money(outstanding.reduce((sum, i) => sum + i.amount_cents, 0))}`}
            </p>
          ) : (
            <p className="text-sm text-ink-soft">
              {c.payment_status === "confirmed_paid" ? "Balance received." : "Check Bookings for payment status and confirmations."}
            </p>
          )}
        </>
      ) : null}

      {primary === "sign" && secondary === "decline" ? (
        <CountersignPanel
          clientName={client}
          clientSignedAt={c.client_signed_at}
          what="the contract"
          freesDate={prettyDate(c.date_iso)}
          consent={c.vendor_esign_consent}
          onSign={(input) => countersignContract(c.booking_id, input)}
          onDecline={(reason) => declineContractSignature(c.booking_id, reason)}
          onDone={onDone}
          actions={more}
          declineLabel="Not yet / decline"
        />
      ) : mode === "void" && secondary === "void" && canVoid ? (
        <VoidContractConfirmation c={c} busy={busy} act={act} onClose={() => setMode("idle")} />
      ) : mode === "resend" && primary === "resend" ? (
        <form className="grid gap-3" onSubmit={(event) => {
          event.preventDefault();
          const days = Number(holdDays);
          if (busy || !Number.isInteger(days) || days < 1 || days > 60) return;
          void onSend(days);
        }}>
          <label className="grid justify-items-start gap-1 text-sm text-ink-soft">
            Hold the event date for this many days
            <input
              type="number"
              min={1}
              max={60}
              required
              value={holdDays}
              onChange={(event) => setHoldDays(event.target.value)}
              className="w-28 rounded-lg border border-card-edge bg-ground-2 px-3 py-2 text-ink"
            />
          </label>
          <p className="text-sm text-ink-soft">The hold ends sooner if the event comes first.</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
            <Button className="col-start-1 row-start-1 w-full sm:w-fit" type="submit" disabled={busy !== null}>{busy === "send" ? "Sending…" : "Send again & hold longer"}</Button>
            <Button className="col-span-full row-start-2 justify-self-start sm:col-span-1 sm:col-start-2 sm:row-start-1" type="button" variant="ghost" disabled={busy !== null} onClick={() => setMode("idle")}>Cancel</Button>
            {more}
          </div>
        </form>
      ) : primary || secondary ? (
        <>
          {primary === "confirm" && scheduleSize > 1 ? (
            <label className="grid justify-items-start gap-1 text-sm text-ink-soft">
              Payment received
              <select
                value={target?.id ?? ""}
                disabled={busy !== null}
                onChange={(event) => setPaymentId(event.target.value)}
                className="w-full max-w-md rounded-lg border border-card-edge bg-ground-2 px-3 py-2 text-ink"
              >
                <option value="">Choose a payment</option>
                {outstanding.map((installment) => (
                  <option key={installment.id} value={installment.id}>
                    {(c.payment_schedule?.indexOf(installment) ?? -1) + 1}. {installment.label} · {money(installment.amount_cents)} · {describeDue(installment)} · {installmentState(installment).text}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
            <div className="col-start-1 row-start-1 min-w-0 [&>a]:w-full [&>button]:w-full sm:[&>a]:w-auto sm:[&>button]:w-auto">
              {primary === "send" ? (
                <Button disabled={busy !== null} onClick={() => void onSend()}>{busy === "send" ? "Sending…" : "Send in chat"}</Button>
              ) : null}
              {primary === "chat" && chatHref ? <LinkButton href={chatHref}>Open chat</LinkButton> : null}
              {primary === "answer" ? <LinkButton href={contractChangesHref(c.booking_id)}>Answer changes</LinkButton> : null}
              {primary === "confirm" ? (
                <Button disabled={busy !== null || !target} onClick={() => {
                  if (target) void act(`pay-${target.id}`, () => confirmInstallment(c.booking_id, target.id));
                }}>
                  {busy && busy === `pay-${target?.id}` ? "Confirming…" : "Confirm received"}
                </Button>
              ) : null}
              {primary === "resend" ? <Button disabled={busy !== null} onClick={() => setMode("resend")}>Send again &amp; hold longer</Button> : null}
            </div>
            <div className="col-span-full row-start-2 flex flex-wrap gap-2 empty:hidden sm:col-span-1 sm:col-start-2 sm:row-start-1">
              {secondary === "edit" && editHref ? <LinkButton href={editHref} variant="ghost">Edit contract</LinkButton> : null}
              {secondary === "chat" && chatHref ? <LinkButton href={chatHref} variant="ghost">Open chat</LinkButton> : null}
              {secondary === "void" && canVoid ? <Button variant="ghost" disabled={busy !== null} onClick={() => setMode("void")}>Void</Button> : null}
              {secondary === "start" && startHref ? <LinkButton href={startHref} variant="ghost">Start a new contract</LinkButton> : null}
            </div>
            {more}
          </div>
        </>
      ) : null}
      {((mode === "void" && secondary === "void" && canVoid) || (!primary && !secondary)) ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">{more}</div>
      ) : null}
    </Card>
  );
}

function VoidContractConfirmation({ c, busy, act, onClose }: ContractActions & { onClose: () => void }) {
  return (
    <div className="col-span-full rounded-lg bg-panel p-3" role="group" aria-label="Confirm void"
      onKeyDown={(event) => {
        if (event.key === "Escape" && busy === null) onClose();
      }}>
      <p className="text-sm text-ink-soft">
        Void this contract? The link stops working and {prettyDate(c.date_iso)} opens up for other bookings.
        {c.guest_email ? " Your client will get an email saying it was withdrawn." : ""}
      </p>
      <div className="mt-2 flex gap-2">
        <Button type="button" size="md" disabled={busy !== null} onClick={() => act("void", () => voidContract(c.booking_id)).then(() => onClose())}>
          {busy === "void" ? "Voiding…" : "Void contract"}
        </Button>
        <Button type="button" variant="ghost" size="md" autoFocus disabled={busy !== null} onClick={onClose}>
          Keep it
        </Button>
      </div>
    </div>
  );
}

function ContractMoreMenu({
  c, busy, act, actions, onResend,
}: ContractActions & { actions: ReturnType<typeof contractActions>; onResend: () => Promise<void> }) {
  const [confirmVoid, setConfirmVoid] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const itemClass = actionMenuItemClass;
  const id = encodeURIComponent(c.booking_id);

  return (
    <div className="contents">
      <ActionMenu label="More actions" menuLabel="Contract actions" triggerRef={trigger} className="col-start-2 row-start-1 self-center sm:col-start-3">
        {actions.view ? (
          <a role="menuitem" tabIndex={-1} className={itemClass} href={guestBookingPreviewLink(c.contract_token)} target="_blank" rel="noopener noreferrer">
            View as client
          </a>
        ) : null}
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={itemClass}
          aria-disabled={busy !== null}
          onClick={() => {
            if (busy === null) void act("pdf", () => downloadContractPdf(c.booking_id));
          }}
        >
          {busy === "pdf" ? "Preparing…" : actions.pdfLabel}
        </button>
        {actions.editHref ? (
          <Link role="menuitem" tabIndex={-1} className={itemClass} href={actions.editHref}>Edit contract</Link>
        ) : null}
        {actions.resend ? (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={itemClass}
            aria-disabled={busy !== null}
            onClick={() => {
              if (busy === null) void onResend();
            }}
          >
            {busy === "send" ? "Sending…" : "Send again & hold longer"}
          </button>
        ) : null}
        {actions.attach ? (
          <>
            <Link role="menuitem" tabIndex={-1} className={itemClass} href={`/contracts/document?kind=addendum&booking=${id}`}>Add an addendum</Link>
            <Link role="menuitem" tabIndex={-1} className={itemClass} href={`/contracts/document?kind=cancellation&booking=${id}`}>Cancellation agreement</Link>
          </>
        ) : null}
        {actions.void ? (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={itemClass}
            aria-disabled={busy !== null}
            data-dismiss-menu={busy === null ? "" : undefined}
            onClick={() => {
              if (busy !== null) return;
              setConfirmVoid(true);
            }}
          >
            Void
          </button>
        ) : null}
      </ActionMenu>
      {confirmVoid && actions.void ? (
        <VoidContractConfirmation c={c} busy={busy} act={act} onClose={() => {
          setConfirmVoid(false);
          trigger.current?.focus();
        }} />
      ) : null}
    </div>
  );
}

function ContractPayments({ c, busy, act }: ContractActions) {
  return (
    <Card className="p-5">
      <h2 className="serif text-lg text-ink">Payments</h2>
      {c.payment_schedule?.length ? (
        <ul className="mt-3 grid gap-2">
          {c.payment_schedule.map((i) => {
            const state = installmentState(i);
            return (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-2">
                <div>
                  <p className="text-ink">
                    {i.label} · {money(i.amount_cents)}
                  </p>
                  <p className="text-sm text-ink-soft">{describeDue(i)}</p>
                  <p className={`text-sm ${state.tone}`}>{state.text}</p>
                </div>
                {!i.confirmed_at ? (
                  <span className="flex flex-wrap gap-2">
                    {i.marked_paid_at ? (
                      // The client says it's sent but nothing arrived (2026-10-26).
                      <Button
                        size="md"
                        variant="quiet"
                        disabled={busy !== null}
                        onClick={() => act(`nr-${i.id}`, () => markPaymentNotReceived(c.booking_id, i.id))}
                      >
                        {busy === `nr-${i.id}` ? "Saving…" : "Not received"}
                      </Button>
                    ) : null}
                    <Button
                      size="md"
                      variant="primary"
                      disabled={busy !== null}
                      onClick={() => act(`pay-${i.id}`, () => confirmInstallment(c.booking_id, i.id))}
                    >
                      {busy === `pay-${i.id}` ? "Confirming…" : "Confirm received"}
                    </Button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        // A contract from before schedules: one deposit and a balance,
        // confirmed from the Bookings page as they always were.
        <div className="mt-3 text-sm text-ink-soft">
          {c.deposit_amount_cents != null ? (
            <p>
              Deposit {money(c.deposit_amount_cents)} ({c.deposit_percent}%)
            </p>
          ) : null}
          <p>Balance: {c.payment_status === "confirmed_paid" ? "received" : "confirm on your Bookings page when it arrives"}.</p>
          <LinkButton href="/my-bookings" variant="ghost" className="mt-2">
            Go to Bookings
          </LinkButton>
        </div>
      )}
    </Card>
  );
}

function ContractDocumentRow({ c, busy, act, doc, client, onDone }: ContractActions & {
  doc: AttachedDocument;
  client: string;
  onDone: (message: string) => void;
}) {
  const [show, setShow] = useState(false);
  const status = documentStatus(doc);
  const { document_id: id } = doc;
  const editable = doc.status === "draft" || doc.status === "sent" || doc.status === "viewed";
  const previewHref = doc.token && doc.status !== "draft" && doc.status !== "voided" ? guestDocumentPreviewLink(doc.token) : null;
  const signing = doc.status === "awaiting_vendor";
  const itemClass = actionMenuItemClass;

  return (
    <li className="grid min-w-0 gap-2 border-t border-line-soft pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-semibold text-ink">{doc.title}</p>
          <p className="text-xs text-ink-faint">{KIND_LABEL[doc.kind]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
          {doc.status === "draft" ? (
            <Button type="button" disabled={busy !== null} onClick={() => void act(`doc-send-${id}`, () => sendDocument(id, Boolean(c.guest_email)))}>
              {busy === `doc-send-${id}` ? "Sending…" : "Send"}
            </Button>
          ) : (
            <Button type="button" aria-expanded={show} onClick={() => setShow(!show)}>
              {show ? "Hide" : signing ? "Sign" : "View"}
            </Button>
          )}
          <ActionMenu label={`More actions for ${doc.title}`} menuLabel={`Actions for ${doc.title}`}>
            <button type="button" role="menuitem" tabIndex={-1} className={itemClass} aria-disabled={busy !== null} onClick={() => {
              if (busy === null) void act(`doc-pdf-${id}`, () => downloadDocumentPdf(id));
            }}>
              {busy === `doc-pdf-${id}` ? "Preparing…" : "PDF"}
            </button>
            {previewHref ? (
              <a role="menuitem" tabIndex={-1} className={itemClass} href={previewHref} target="_blank" rel="noopener noreferrer">View as client</a>
            ) : null}
            {editable ? (
              <>
                <Link role="menuitem" tabIndex={-1} className={itemClass}
                  href={`/contracts/document?booking=${encodeURIComponent(c.booking_id)}&id=${encodeURIComponent(id)}`}
                >Edit</Link>
                <button type="button" role="menuitem" tabIndex={-1} className={itemClass} aria-disabled={busy !== null} onClick={() => {
                  if (busy === null) void act(`doc-void-${id}`, () => voidDocument(id));
                }}>
                  {busy === `doc-void-${id}` ? "Voiding…" : "Void"}
                </button>
              </>
            ) : null}
          </ActionMenu>
        </div>
      </div>
      {show && signing ? (
        <CountersignPanel
          startSigning
          clientName={doc.signer_name || client}
          clientSignedAt={doc.client_signed_at}
          what={`“${doc.title}”`}
          freesDate={null}
          documentKind={doc.kind === "cancellation" ? "cancellation" : "addendum"}
          consent={doc.vendor_esign_consent}
          onSign={(input) => countersignDocument(id, input)}
          onDecline={(reason) => declineDocumentSignature(id, reason)}
          onDone={onDone}
        />
      ) : null}
      {show && !signing && doc.status !== "draft" ? (
        <div className="grid gap-2 rounded-lg bg-panel p-3 text-sm text-ink-soft">
          {doc.signed_at && doc.signer_name ? (
            <p>Signed by {doc.signer_name}{doc.vendor_signer_name ? ` and ${doc.vendor_signer_name}` : ""} on {prettyDate(doc.signed_at)}.</p>
          ) : null}
          {editable && doc.token ? (
            <label className="grid min-w-0 gap-1">
              Signing link for manual delivery
              <input readOnly value={guestDocumentLink(doc.token)} className="w-full min-w-0 rounded-md border border-card-edge bg-card px-2 py-1 text-ink" />
            </label>
          ) : null}
          {doc.decline_reason || doc.vendor_decline_reason ? <p>{doc.vendor_decline_reason || doc.decline_reason}</p> : null}
          {(doc.sections ?? []).map((section) => (
            <div key={section.key} className="min-w-0 break-words">
              <p className="font-semibold text-ink">{section.title}</p>
              <p className="whitespace-pre-wrap">{section.body}</p>
            </div>
          ))}
          {doc.line_items?.map((item, index) => (
            <p key={index}>{item.name} · {item.quantity} × {money(item.unit_price_cents)}</p>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function ContractDocuments({ docs, ...props }: ContractActions & {
  docs: AttachedDocument[];
  client: string;
  onDone: (message: string) => void;
}) {
  return (
    <Card className="p-5">
      <h2 className="serif text-lg text-ink">Documents</h2>
      {docs.length ? (
        <ul className="mt-3 grid gap-3">
          {docs.map((doc) => <ContractDocumentRow key={`${doc.document_id}:${doc.status}`} doc={doc} {...props} />)}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-faint">Addenda and cancellation agreements will appear here.</p>
      )}
    </Card>
  );
}

function ContractActivity({ c }: { c: Contract }) {
  const [expanded, setExpanded] = useState(false);
  const events = visibleEvents(c.timeline ?? []).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <section aria-label="Activity">
      <Card className="p-5">
        <h2 className="serif text-lg text-ink">Activity</h2>
        {events.length ? (
          <ol className="mt-3 grid gap-2">
            {(expanded ? events : events.slice(0, 4)).map((event, index) => {
              const warning = isActivityWarning(event);
              return (
                <li key={`${event.at}-${event.kind}-${index}`} className="grid gap-1 rounded-lg text-sm sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-3">
                  <time dateTime={event.at} className="text-ink-faint">{when(event.at)}</time>
                  <span className={warning ? "break-words rounded-md bg-gold/10 px-2 py-1 font-medium text-ink" : "min-w-0 break-words text-ink"}>
                    {warning ? "Warning: " : ""}{describeEvent(event, c)}
                  </span>
                </li>
              );
            })}
          </ol>
        ) : <p className="mt-2 text-sm text-ink-soft">No activity yet.</p>}
        {events.length > 4 ? (
          <Button className="mt-3" type="button" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show less" : `Show all (${events.length})`}
          </Button>
        ) : null}
      </Card>
    </section>
  );
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function installmentState(i: Installment): { text: string; tone: string } {
  if (i.confirmed_at) return { text: "Received", tone: "text-green" };
  if (i.marked_paid_at) {
    const via = i.paid_via === "venmo" ? " by Venmo" : i.paid_via === "zelle" ? " by Zelle" : "";
    return { text: `Client says it's sent${via}`, tone: "text-maroon dark:text-gold" };
  }
  return { text: "Awaiting payment", tone: "text-ink-soft" };
}

function ContractViewInner() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  // What the negotiation workspace just did, when it sends the vendor here.
  const notice = params.get("notice");

  const [c, setC] = useState<Contract | null>(null);
  const [vendor, setVendor] = useState<VendorDetail | null>(null);
  const [docs, setDocs] = useState<AttachedDocument[]>([]);
  const [links, setLinks] = useState<{ bookingId: string; chatHref: string | null; startHref: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const inFlight = useRef(false);
  /** What signing or declining just did (the countersign panel). */
  const [done, setDone] = useState<string | null>(null);
  /** The send went through but the client's email didn't (backend email_sent). */
  const [emailWarning, setEmailWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.replace(`/login?next=${encodeURIComponent(`/contracts/view?id=${id}`)}&role=vendor`);
  }, [authLoading, user, router, id]);

  const dataVersion = useDataVersion();
  const load = useCallback(() => contractById(id), [id]);

  useEffect(() => {
    if (!user || !id) return;
    let cancelled = false;
    Promise.all([load(), contractDocuments(id).catch(() => ({ items: [] as AttachedDocument[] }))])
      .then(([res, attached]) => {
        if (cancelled) return;
        setC(res);
        setDocs(attached.items);
      })
      .catch((err) => !cancelled && setError(err instanceof ApiError ? err.message : "Couldn't load this contract."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [user, id, load, dataVersion]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void myVendor().then((profile) => {
      if (!cancelled) setVendor(profile);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, dataVersion]);

  const bookingId = c?.booking_id === id ? c.booking_id : null;
  useEffect(() => {
    if (!user || !bookingId) return;
    let cancelled = false;
    void Promise.all([
      myConversations().catch(() => []),
      myLeads().catch(() => null),
    ]).then(([conversations, leads]) => {
      if (cancelled) return;
      const bookingThreads = conversations
        .filter((thread) => thread.booking_id === bookingId && thread.subject_type !== "bundle")
        .map((thread) => thread.conversation_id);
      const linkedLeads = leads?.items.filter((lead) => lead.converted_booking_id === bookingId) ?? [];
      const ids = new Set((bookingThreads.length ? bookingThreads : linkedLeads.map((lead) => lead.conversation_id)).filter(Boolean));
      const conversationId = ids.size === 1 ? [...ids][0] : null;
      const leadId = linkedLeads.length === 1 ? linkedLeads[0].lead_id : null;
      setLinks({
        bookingId,
        chatHref: conversationId ? `/conversation?id=${encodeURIComponent(conversationId)}` : null,
        startHref: leadId ? `/contracts/new?lead=${encodeURIComponent(leadId)}`
          : conversationId ? `/contracts/new?conversation=${encodeURIComponent(conversationId)}` : null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [user, bookingId, dataVersion]);

  function onDone(message: string) {
    setDone(message);
    void act("reload", async () => {});
  }

  /** Do something, then re-read the contract so the timeline catches up. */
  async function act(key: string, fn: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(key);
    setError(null);
    try {
      await fn();
      // The action was a write, so these go to the server (lib/dataCache).
      const [fresh, attached] = await Promise.all([load(), contractDocuments(id).catch(() => null)]);
      setC(fresh);
      if (attached) setDocs(attached.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't work — try again.");
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  if (authLoading || !user || (loading && id)) {
    return <ContractViewSkeleton />;
  }
  if (!c) {
    return (
      <div className="py-20 text-center">
        <p role="alert" className="text-ink-soft">{error ?? "No contract picked."}</p>
        <LinkButton href="/contracts" variant="ghost" className="mt-4">
          All contracts
        </LinkButton>
      </div>
    );
  }

  const chatHref = links?.bookingId === bookingId ? links.chatHref : null;
  const startHref = links?.bookingId === bookingId ? links.startHref : null;
  const step = contractNextStep(c, { chat: Boolean(chatHref), start: Boolean(startHref) });
  const { status } = step;
  const actions = contractActions(c);
  const client = c.guest_name || c.signer_name || "your client";
  const pill: { label: string; tone: Tone } = step.state === "changes"
    ? { label: "Changes requested", tone: "amber" }
    : (STATUS[status] ?? { label: status, tone: "grey" });

  const onSend = (holdDays?: number) => act("send", async () => {
    const sent = await sendContract(c.booking_id, { emailClient: true, holdDays });
    if (sent.email_sent === false) setEmailWarning(sendNotice(false, c.guest_name));
  });

  const service = c.service_name || c.line_items?.[0]?.name;
  const contact = [c.guest_email, c.guest_phone].filter(Boolean).join(" · ");
  const paper = (
    <ContractPaper
      draft={fromContract(c)}
      markOf={() => null}
      vendorName={c.signed_at && c.vendor_display_name
        ? c.vendor_display_name
        : vendor?.business_name?.trim() || c.vendor_display_name || vendorName(vendor, vendorName(user, "You"))}
      clientName={c.guest_name || c.signer_name || "Client"}
      title={c.document_title || `${c.line_items?.[0]?.name ?? "Services"} agreement`}
    />
  );

  return (
    <div className="mx-auto w-[min(760px,100%-2rem)]">
      <Link href="/contracts" className="eyebrow hover:text-gold">
        ← All contracts
      </Link>
      <header className="mt-3 grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 break-words">
          <h1 className="serif text-3xl text-maroon dark:text-gold">{c.guest_name || c.signer_name || "Your client"}</h1>
          <p className="mt-1 text-ink-soft">
            {[service, describeWhen(c.date_iso, c.date_end, c.time_start, c.time_end), c.location].filter(Boolean).join(" · ")}
          </p>
          {contact ? <p className="mt-1 break-words text-sm text-ink-soft">{contact}</p> : null}
          {chatHref ? (
            <Link href={chatHref} className="mt-2 inline-block text-sm font-semibold text-gold hover:underline">
              Open chat
            </Link>
          ) : null}
        </div>
        <div className="grid justify-items-end gap-1 text-right">
          <p className="serif text-2xl text-ink">{money(c.amount_cents)}</p>
          <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
        </div>
      </header>

      {notice || done ? (
        <p role="status" className="mt-4 rounded-lg bg-ground-2 px-3 py-2 text-sm text-ink-soft">
          ✓ {done ?? notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 rounded-lg bg-maroon/10 px-3 py-2 text-sm text-maroon dark:text-gold">
          {error}
        </p>
      ) : null}
      {emailWarning ? (
        <p role="status" className="mt-4 rounded-lg bg-gold/10 px-3 py-2 text-sm text-ink">
          {emailWarning}
        </p>
      ) : null}
      <div className="mt-5 grid gap-3">
        <NextStepCard
          key={`${c.booking_id}:${step.state}`}
          c={c}
          busy={busy}
          act={act}
          step={step}
          client={client}
          chatHref={chatHref}
          startHref={startHref}
          editHref={actions.editHref}
          canVoid={actions.void}
          onDone={onDone}
          onSend={onSend}
          more={
            <ContractMoreMenu
              key={c.booking_id}
              c={c}
              busy={busy}
              act={act}
              actions={actions}
              onResend={onSend}
            />
          }
        />

        {/* Keep existing document actions available for any unsigned record with attachments. */}
        {!c.signed_at && docs.length > 0 ? (
          <ContractDocuments c={c} busy={busy} act={act} docs={docs} client={client} onDone={onDone} />
        ) : null}
      </div>

      <div className="mt-6 grid gap-5">
        {c.signed_at ? (
          <>
            {status === "signed" ? <ContractPayments c={c} busy={busy} act={act} /> : null}
            <details key={c.booking_id} className="group rounded-xl border border-line-soft bg-panel">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">
                <span className="group-open:hidden">Show signed contract</span>
                <span className="hidden group-open:inline">Hide signed contract</span>
              </summary>
              <div className="p-4 pt-0">{paper}</div>
            </details>
            <ContractDocuments c={c} busy={busy} act={act} docs={docs} client={client} onDone={onDone} />
          </>
        ) : paper}
        <ContractActivity key={c.booking_id} c={c} />
        {c.signed_snapshot_sha256 ? (
          <section aria-label="Signature details">
            <Card className="p-5">
              <h2 className="serif text-lg text-ink">Signature details</h2>
              <p className="mt-2 break-all text-xs text-ink-soft">Signed copy fingerprint (SHA-256): {c.signed_snapshot_sha256}</p>
            </Card>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default function ContractViewPage() {
  return (
    <Suspense fallback={<ContractViewSkeleton />}>
      <ContractViewInner />
    </Suspense>
  );
}
