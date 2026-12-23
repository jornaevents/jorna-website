"use client";

// A client's chat with a vendor or a plan's group (moved out of
// app/conversation, 2026-12-03, so Messages can show it beside the list).

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { prettyDate } from "@/lib/myEvents";
import { InquiryCard } from "@jorna/shared/components/InquiryCard";
import { InquiryRequestCard } from "@jorna/shared/components/InquiryRequestCard";
import { DetailProposalCard, ProposeDetailForm, isDetailProposal, packageInChat, todayIso, type AddOnChoice } from "@jorna/shared/components/DetailProposal";
import { agreedPrefill } from "@jorna/shared/lib/agreedInChat";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@jorna/shared/lib/api";
import { offerTarget } from "@jorna/shared/lib/offerTarget";
import { LABEL_TEXT, LABEL_TONE, knownLabel } from "@jorna/shared/lib/messageLabels";
import { StatusPill } from "@jorna/shared/components/ui";
import {
  answerDetail,
  getConversation,
  getConversationMessages,
  listServices,
  proposeDetail,
  sendConversationMessage,
} from "@/lib/jorna";
import { openConversationSocket } from "@/lib/chat";
import { categoryLabel, type ConversationSummary, type GroupMessage } from "@/lib/types";
import { ModerationMenu } from "@/components/ModerationMenu";
import { ChatSidebar } from "@/components/ChatSidebar";
import { InquirySheet } from "@/components/InquiryButton";
import { contractInChatPath } from "@/lib/contract";
import { Drawer } from "@/components/Drawer";
import { CallButton } from "@jorna/shared/components/calls/CallButton";
import { CallMessageCard } from "@jorna/shared/components/calls/CallMessageCard";

function clockTime(iso: string): string {
  const t = Date.parse(iso.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function money(cents?: number | null): string | null {
  return cents == null ? null : `$${(cents / 100).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}`;
}

/**
 * A price offer, in the thread it belongs to.
 *
 * The negotiation panel used to render its own history beside the chat, so a
 * haggle was a second conversation with no ordering against the first — "we'd
 * do $2,800 if you drop the second shooter" sat in a different box from the
 * reply that answered it. The card is drawn from the message's own `meta`, and
 * `content` is a full sentence underneath it, so a message whose kind this
 * build doesn't know still reads correctly.
 */
function OfferCard({
  message,
  mine,
  conversation,
}: {
  message: GroupMessage;
  mine: boolean;
  /** The thread, for an offer that doesn't say which booking it's about
   *  (see offerTarget). A plan id is what "Answer on the booking" needs to
   *  land on the specific card; without one the link falls back to the
   *  dashboard. */
  conversation: ConversationSummary | null;
}) {
  const meta = message.meta ?? {};
  const amount = money(meta.amount_cents);
  const settled = meta.action === "accept" || meta.action === "reject";
  const tone =
    meta.action === "accept"
      ? "border-green/50 bg-green/[0.08]"
      : meta.action === "reject"
        ? "border-card-edge bg-panel"
        : "border-gold/50 bg-gold/[0.08]";
  const { bookingId, bundleId } = offerTarget(meta, conversation);

  return (
    <div className={`max-w-[80%] rounded-2xl border px-3.5 py-2.5 ${tone}`}>
      <p className="text-[0.65rem] font-bold uppercase tracking-[0.14em] text-ink-faint">
        {meta.action === "accept"
          ? "Agreed"
          : meta.action === "reject"
            ? "Declined"
            : mine
              ? "Your offer"
              : "Their offer"}
      </p>
      {amount && !settled ? (
        <p className="serif mt-0.5 text-2xl text-ink">{amount}</p>
      ) : null}
      {amount && meta.action === "accept" ? (
        <p className="serif mt-0.5 text-2xl text-green">{amount}</p>
      ) : null}
      <p className="mt-1 text-sm text-ink-soft">{message.content}</p>
      {/* The buttons live on the booking, not here. Accepting a price approves
          a booking and changes what is owed, and a chat bubble is the wrong
          place to be holding money — the plan page owns that, and says so. */}
      {!settled ? (
        <Link
          href={
            bundleId && bookingId ? `/bundle?id=${bundleId}#booking-${bookingId}` : "/bundles"
          }
          className="mt-2 inline-block text-xs font-medium text-maroon hover:underline dark:text-gold"
        >
          Answer on the booking →
        </Link>
      ) : null}
    </div>
  );
}

/**
 * One chat: its header, the messages and the composer. Fills whatever box it's
 * put in — Messages gives it the right-hand pane, sized to the screen — and
 * only its message pane scrolls.
 */
export function ConversationThread({
  conversationId,
  onBack,
  backLabel = "Back to conversations",
  backOnPhoneOnly = false,
}: {
  conversationId: string;
  /** The back arrow in the header, when there's somewhere to go back to. */
  onBack?: () => void;
  backLabel?: string;
  /** Beside the list on a wide screen there's nothing to go back to. */
  backOnPhoneOnly?: boolean;
}) {
  const { user } = useAuth();

  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [meta, setMeta] = useState<ConversationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState(false);
  const [inquiring, setInquiring] = useState(false);
  // Propose a detail to the vendor (backend DECISIONS #59).
  const [proposing, setProposing] = useState(false);
  const [addons, setAddons] = useState<AddOnChoice[]>([]);
  // The vendor's packages, for the price's default unit (packageInChat).
  const [packages, setPackages] = useState<Parameters<typeof packageInChat>[1]>([]);

  // The message pane is the only thing on this page that scrolls (the page
  // itself is sized to the screen), so "go to the newest" moves the pane and
  // never the window. scrollIntoView used to move both, every poll.
  const paneRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  // Which thread the pane has already been opened at the bottom of.
  const openedRef = useRef<string | null>(null);
  const [newBelow, setNewBelow] = useState(false);

  // Merge a message in by id — the socket echo, the POST response, and the poll
  // all converge on the same message_id without duplicating.
  // A poll that brings nothing new or changed hands back the same array, so
  // it re-renders nothing — and moves nothing.
  const upsert = useCallback((incoming: GroupMessage | GroupMessage[]) => {
    setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.message_id, m]));
      let changed = false;
      for (const m of Array.isArray(incoming) ? incoming : [incoming]) {
        const had = byId.get(m.message_id);
        if (had && JSON.stringify(had) === JSON.stringify(m)) continue;
        byId.set(m.message_id, m);
        changed = true;
      }
      if (!changed) return prev;
      return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  // A promise chain, not async/await: state is only set once the request
  // settles, so the effect below never updates state synchronously.
  const loadMessages = useCallback(() => {
    if (!conversationId) return Promise.resolve();
    return getConversationMessages(conversationId, { limit: 100 })
      .then(
        (res) => upsert(res.items),
        (err) => setError(err instanceof ApiError ? err.message : "Couldn't load this conversation."),
      )
      .finally(() => setLoading(false));
  }, [conversationId, upsert]);

  // A booking's steps — an offer, a contract sent or signed, a payment —
  // arrive here as offer and system lines, and each can move the label in
  // the header, so a new one re-reads it.
  const lastStep =
    messages.findLast(
      (m) => m.kind === "offer" || m.kind === "system" || m.kind === "contract" || Boolean(m.meta?.inquiry),
    )?.message_id ?? null;

  // Who this is with, and what it's about.
  useEffect(() => {
    if (!conversationId || !user) return;
    let cancelled = false;
    getConversation(conversationId)
      .then((c) => !cancelled && setMeta(c))
      .catch(() => {
        /* the thread still works unnamed; the messages are the point */
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, user, lastStep]);

  // Initial load, live socket, and a 5s poll fallback.
  useEffect(() => {
    if (!conversationId || !user) return;
    void loadMessages();

    const socket = openConversationSocket(conversationId, {
      onMessage: upsert,
      onOpen: () => setLive(true),
      onClose: () => setLive(false),
    });
    const poll = setInterval(loadMessages, 5000);

    return () => {
      socket.close();
      clearInterval(poll);
    };
  }, [conversationId, user, loadMessages, upsert]);

  // Go to the newest message only for a reason: once when the thread opens,
  // after you send, or when one arrives while you're already at the bottom.
  // Reading further up, a new message shows a pill instead of yanking you down.
  const lastMessage = messages.at(-1);
  const lastId = lastMessage?.message_id ?? null;
  const lastMine = Boolean(user && lastMessage?.sender_id === user.user_id);
  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane || !lastId || !conversationId) return;
    if (openedRef.current !== conversationId) {
      openedRef.current = conversationId;
      pane.scrollTop = pane.scrollHeight;
      atBottomRef.current = true;
      return;
    }
    if (atBottomRef.current || lastMine) {
      pane.scrollTo({ top: pane.scrollHeight, behavior: "smooth" });
      atBottomRef.current = true;
    } else {
      requestAnimationFrame(() => setNewBelow(true));
    }
  }, [lastId, lastMine, conversationId, loading]);

  // Things above or inside the pane change its size after it opens — the
  // inquiry strip once the thread's details load, a card filling in, the
  // propose form. At the bottom, stay at the bottom through those.
  const hasMessages = messages.length > 0;
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane || typeof ResizeObserver === "undefined") return;
    const pin = () => {
      if (atBottomRef.current) pane.scrollTop = pane.scrollHeight;
    };
    const observer = new ResizeObserver(pin);
    observer.observe(pane);
    if (pane.firstElementChild) observer.observe(pane.firstElementChild);
    return () => observer.disconnect();
  }, [loading, hasMessages]);

  function toNewest() {
    const pane = paneRef.current;
    if (!pane) return;
    pane.scrollTo({ top: pane.scrollHeight, behavior: "smooth" });
    atBottomRef.current = true;
    setNewBelow(false);
  }

  async function send() {
    const content = draft.trim();
    if (!content || !conversationId) return;
    setSending(true);
    setError(null);
    try {
      const msg = await sendConversationMessage(conversationId, content);
      upsert(msg);
      setDraft("");
      atBottomRef.current = true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't send. Try again.");
    } finally {
      setSending(false);
    }
  }

  if (!user || loading) {
    return (
      <div className="grid h-full place-items-center bg-panel">
        <p className="text-sm text-ink-faint">Loading…</p>
      </div>
    );
  }

  // Only offered on a two-person thread: blocking one member of a group chat
  // you're both in is a different question, and one this doesn't answer.
  const otherMember =
    meta?.members && meta.members.length === 2
      ? meta.members.find((m) => m.user_id !== user.user_id)
      : undefined;
  // Where things stand with this vendor, in the words the vendor sees.
  const stage = knownLabel(meta?.label);
  // A thread with one vendor gets the panel beside it: the latest contract
  // sent here, or the booking the thread is about.
  const sidebarVendor = meta?.vendor_id ?? null;
  // Every contract starts from the inquiry form (backend DECISIONS #54): a
  // chat that began with a question offers it until it's sent.
  const needsInquiry = Boolean(sidebarVendor && meta?.has_inquiry === false);
  const vendorName = meta?.name || "this vendor";

  function openPropose() {
    setProposing(true);
    if (!sidebarVendor) return;
    listServices({ vendor_id: sidebarVendor, limit: 50 })
      .then((page) => {
        const seen = new Map<string, AddOnChoice>();
        for (const svc of page.items) for (const a of svc.add_ons ?? []) if (a.id && !seen.has(a.id)) seen.set(a.id, { id: a.id, name: a.name });
        setAddons([...seen.values()]);
        setPackages(page.items);
      })
      .catch(() => {});
  }

  function inquirySent() {
    setInquiring(false);
    void loadMessages();
  }
  const sidebarBooking =
    messages.findLast((m) => m.kind === "contract" && typeof m.meta?.booking_id === "string")?.meta?.booking_id ??
    meta?.booking_id ??
    null;

  const where = [meta?.vendor_category ? categoryLabel(meta.vendor_category) : null, meta?.event_name]
    .filter(Boolean)
    .join(" · ");
  const subtitle =
    where ||
    (meta?.subject_type === "enquiry"
      ? "Just the two of you"
      : meta?.subject_type === "booking"
        ? "About one booking"
        : meta?.type === "vendors_only"
          ? "Your vendors, without you"
          : `${meta?.member_count ?? 0} people`);

  return (
    <section
      aria-label={meta?.name ? `Chat with ${meta.name}` : "Chat"}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-panel"
    >
      {/* Whose chat this is, what it's about, and where things stand. */}
      <header className="flex shrink-0 items-start gap-3 border-b border-card-edge bg-card px-4 py-3">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-card-edge text-ink hover:border-gold ${
              backOnPhoneOnly ? "desk:hidden" : ""
            }`}
          >
            <span aria-hidden="true">←</span>
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-serif text-lg leading-tight font-bold tracking-[-0.02em] text-ink">
            {meta?.name || "Conversation"}
          </h2>
          <p className="truncate text-xs text-ink-faint">{subtitle}</p>
          {stage ? (
            <p className="mt-1 flex min-w-0 items-center gap-1.5">
              <StatusPill tone={LABEL_TONE[stage.stage]} dot>
                {LABEL_TEXT[stage.stage]}
              </StatusPill>
              {stage.service_name ? (
                <span className="truncate text-xs text-ink-faint">{stage.service_name}</span>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {meta?.event_id && sidebarVendor ? (
            <Link
              href={`/event?id=${meta.event_id}`}
              className="hidden text-xs font-semibold text-maroon hover:underline sm:inline dark:text-gold"
            >
              View vendor in event →
            </Link>
          ) : null}
          {meta ? <CallButton conversation={meta} name={meta.name || "your vendor"} /> : null}
          {sidebarVendor ? (
            <button
              type="button"
              onClick={() => setShowDetails(true)}
              className="rounded-full border border-card-edge px-3 py-1 text-xs font-semibold text-ink-soft hover:text-ink"
            >
              Details
            </button>
          ) : null}
          <span
            className={`text-xs ${live ? "text-green" : "text-ink-faint"}`}
            title={live ? "Live" : "Reconnecting…"}
          >
            ● <span className="max-sm:sr-only">{live ? "Live" : "Offline"}</span>
          </span>
          {/* Block and report, on the surface where a stranger can now reach
              you — behind ⋯, so the report form doesn't open inside the
              header and push the chat down. */}
          {otherMember ? (
            <div className="relative">
              <button
                type="button"
                aria-label="More options"
                aria-expanded={safetyOpen}
                onClick={() => setSafetyOpen((v) => !v)}
                className="grid size-8 place-items-center rounded-full border border-card-edge text-ink-soft hover:text-ink"
              >
                ⋯
              </button>
              {safetyOpen ? (
                <div className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-card-edge bg-card p-3 shadow-lg">
                  <ModerationMenu
                    targetType="conversation"
                    targetId={conversationId}
                    blockUserId={otherMember.user_id}
                    label="this person"
                  />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      {/* One line, not a block: every contract starts from the inquiry
          (backend DECISIONS #54), but it shouldn't cost the thread its room. */}
      {needsInquiry ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gold/40 bg-card px-4 py-2">
          <p className="min-w-0 truncate text-sm text-ink-soft">
            Ready to book? Send {vendorName} your event details.
          </p>
          <button
            type="button"
            onClick={() => setInquiring(true)}
            className="shrink-0 rounded-full bg-maroon px-3 py-1.5 text-xs font-semibold text-ground hover:brightness-110 dark:bg-gold dark:text-[#2A0C19]"
          >
            Send inquiry
          </button>
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={paneRef}
        data-testid="message-pane"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottomRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (atBottomRef.current && newBelow) setNewBelow(false);
        }}
      >
        {messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">
            No messages yet — say hello.
          </p>
        ) : (
          <div className="grid gap-2.5">
            {messages.map((m) => {
              const mine = m.sender_id === user.user_id;
              // An event log line ("date change accepted"), not a message
              // from either party — centered, unattributed, no left/right
              // side to pick.
              if (m.kind === "call") {
                return <CallMessageCard key={m.message_id} text={m.content} status={(m.meta as { status?: string } | null | undefined)?.status ?? null} />;
              }
              if (m.kind === "system") {
                return (
                  <div key={m.message_id} className="flex justify-center py-1">
                    {/* bg-card, not bg-panel — the thread's own background is
                        panel, and a pill matching it would be invisible. */}
                    <span className="mx-auto max-w-[85%] rounded-full bg-card px-3 py-1 text-center text-xs text-ink-faint">
                      {m.content}
                    </span>
                  </div>
                );
              }
              return (
                <div
                  key={m.message_id}
                  className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                >
                  {!mine && m.sender_name ? (
                    <span className="mb-0.5 px-1 text-[0.7rem] text-ink-faint">
                      {m.sender_name}
                    </span>
                  ) : null}
                  {m.kind === "offer" ? (
                    <OfferCard message={m} mine={mine} conversation={meta} />
                  ) : m.kind === "contract" && typeof m.meta?.booking_id === "string" ? (
                    <ContractCard text={m.content} bookingId={m.meta.booking_id} mine={mine} meta={m.meta} />
                  ) : m.kind === "detail_proposal" && isDetailProposal(m.meta) ? (
                    <DetailProposalCard
                      meta={m.meta}
                      mine={mine}
                      who={m.sender_name || meta?.name || "They"}
                      onAnswer={(agree) =>
                        answerDetail(conversationId, m.message_id, agree).then(upsert, (err) => {
                          throw new Error(err instanceof ApiError ? err.message : "That didn't work. Try again.");
                        })
                      }
                    />
                  ) : m.kind === "inquiry_request" ? (
                    <InquiryRequestCard
                      mine={mine}
                      vendorName={m.sender_name ?? meta?.name}
                      sent={meta?.has_inquiry === true}
                      action={
                        sidebarVendor ? (
                          <button
                            type="button"
                            onClick={() => setInquiring(true)}
                            className="inline-flex items-center rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-ground hover:brightness-110 dark:bg-gold dark:text-[#2A0C19]"
                          >
                            Fill in inquiry
                          </button>
                        ) : null
                      }
                    />
                  ) : m.meta?.inquiry?.lead_id ? (
                    <InquiryCard inquiry={m.meta.inquiry} mine={mine} />
                  ) : (
                    <div
                      className={`max-w-[80%] break-words rounded-2xl px-3.5 py-2 text-sm ${
                        mine
                          ? "bg-maroon text-ground dark:bg-gold dark:text-[#2A0C19]"
                          : "bg-card text-ink"
                      }`}
                    >
                      {/* The listing a question was asked from, when it was
                          asked from one — otherwise a vendor with nine
                          packages gets "are you free on the 14th?" and no way
                          to know which one it's about. */}
                      {m.meta?.service_name ? (
                        <span
                          className={`mb-1 block text-[0.7rem] ${
                            mine ? "opacity-80" : "text-ink-faint"
                          }`}
                        >
                          About {m.meta.service_name}
                        </span>
                      ) : null}
                      {m.content}
                    </div>
                  )}
                  <span className="mt-0.5 px-1 text-[0.65rem] text-ink-faint">
                    {clockTime(m.created_at)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {newBelow ? (
        <button
          type="button"
          onClick={toNewest}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-maroon px-4 py-1.5 text-xs font-semibold text-ground shadow-lg hover:brightness-110 dark:bg-gold dark:text-[#2A0C19]"
        >
          New messages ↓
        </button>
      ) : null}
      </div>

      {error ? (
        <p className="px-4 pt-2 text-center text-xs text-maroon dark:text-gold">{error}</p>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="flex shrink-0 items-end gap-2 px-3 pt-2 pb-1"
      >
        {sidebarVendor ? (
          <div className="relative">
            <button
              type="button"
              aria-label="More actions"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className="grid size-10 place-items-center rounded-full border border-card-edge bg-card text-lg text-ink-soft hover:text-ink"
            >
              ＋
            </button>
            {moreOpen ? (
              <div
                role="menu"
                className="absolute bottom-12 left-0 z-20 grid w-52 gap-0.5 rounded-xl border border-card-edge bg-card p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    openPropose();
                  }}
                  className="rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-panel"
                >
                  Propose a detail
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    setInquiring(true);
                  }}
                  className="rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-panel"
                >
                  {meta?.has_inquiry ? "Update your inquiry" : "Send inquiry"}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          aria-label={meta?.name ? `Message ${meta.name}` : "Message"}
          placeholder="Message…"
          className="max-h-32 min-w-0 flex-1 resize-none rounded-2xl border border-card-edge bg-ground-2 px-4 py-2.5 text-ink outline-none focus:border-gold"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="rounded-full bg-maroon px-5 py-2.5 font-semibold text-ground transition hover:brightness-110 disabled:opacity-50 dark:bg-gold dark:text-[#2A0C19]"
        >
          Send
        </button>
      </form>
      {/* Contracts arrive here as cards (backend DECISIONS #48); what they
          say is settled on the contract and in the event, not by message. */}
      <p className="shrink-0 px-4 pb-2 text-center text-xs text-ink-faint">
        {sidebarBooking ? "Review prices and changes in your contract." : "\u00a0"}
      </p>

      {showDetails && sidebarVendor ? (
        <Drawer label="Booking details" onClose={() => setShowDetails(false)}>
          <ChatSidebar vendorId={sidebarVendor} bookingId={sidebarBooking} lastStep={lastStep} />
        </Drawer>
      ) : null}
      {proposing && sidebarVendor ? (
        <Drawer label="Propose a detail" onClose={() => setProposing(false)}>
          <ProposeDetailForm
            addons={addons}
            pkg={packageInChat(messages, packages)}
            onClose={() => setProposing(false)}
            onPropose={(field, value, unit) =>
              proposeDetail(conversationId, field, value, unit).then(upsert, (err) => {
                throw new Error(err instanceof ApiError ? err.message : "Couldn't propose that. Try again.");
              })
            }
          />
        </Drawer>
      ) : null}
      {inquiring && sidebarVendor ? (
        <InquirySheet
          vendorId={sidebarVendor}
          vendorName={vendorName}
          eventId={meta?.event_id ?? null}
          agreed={agreedPrefill(messages, todayIso())}
          onSent={inquirySent}
          onClose={() => setInquiring(false)}
        />
      ) : null}
    </section>
  );
}

/** A contract sent in the chat (backend DECISIONS #48). The whole card is
 *  the link, and it opens the contract as it stands now, not as it was when
 *  this message was sent. */
function ContractCard({
  text,
  bookingId,
  mine,
  meta,
}: {
  text: string;
  bookingId: string;
  mine: boolean;
  meta?: { amount_cents?: unknown; date_iso?: unknown } | null;
}) {
  // What and when, so the card says something before it's opened (staging
  // walkthrough #17). A contract sent before the backend added them has none.
  const amount = typeof meta?.amount_cents === "number" && meta.amount_cents > 0 ? money(meta.amount_cents) : null;
  const when = typeof meta?.date_iso === "string" ? prettyDate(meta.date_iso) : null;
  const facts = [amount, when].filter(Boolean).join(" · ");
  return (
    <Link
      href={contractInChatPath(bookingId)}
      className="group block w-[min(320px,85vw)] rounded-2xl border border-card-edge bg-card p-4 transition hover:border-gold"
    >
      <p className="eyebrow">Contract</p>
      <p className="mt-1.5 text-sm text-ink">{mine ? "You sent a contract." : text}</p>
      {facts ? <p className="mt-1 text-sm font-semibold text-ink" data-testid="contract-card-facts">{facts}</p> : null}
      <span className="mt-3 inline-flex items-center rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-ground group-hover:brightness-110">
        Open contract
      </span>
    </Link>
  );
}
