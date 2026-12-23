"use client";

// The client's Messages (2026-12-03, from the Jorna-Client design): events,
// then the vendor categories in one, then that category's chats beside the
// open one. A full wedding and a birthday used to be one long list. Where
// you are lives in the URL — ?event=, &cat=, &c= — so links, the back
// button and notifications land in the right place.
//
// The grouping rules are lib/messagesInbox; the chat itself is
// components/ConversationThread.

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@jorna/shared/lib/api";
import { listBundles, listConversations, listEvents } from "@/lib/jorna";
import type { BundleDetail, ConversationSummary, EventItem } from "@/lib/types";
import { LinkButton, StatusPill } from "@jorna/shared/components/ui";
import { LABEL_TEXT, LABEL_TONE, knownLabel } from "@jorna/shared/lib/messageLabels";
import { signInUrl } from "@/lib/vendorSite";
import { MessagesSkeleton } from "@/components/Skeletons";
import { ConversationThread } from "@/components/ConversationThread";
import { CategoryIcon, iconForCategory } from "@/components/ExploreCategories";
import {
  NO_EVENT,
  categoriesIn,
  categoryOf,
  eventDates,
  inboxEvents,
  needsCategoryStep,
  placeOf,
  type InboxEvent,
} from "@/lib/messagesInbox";

function timeAgo(iso?: string | null): string {
  if (!iso) return "";
  const then = Date.parse(iso.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(then)) return "";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

/**
 * What to call a chat. The server names them — a plan chat after its plan, a
 * two-person thread after whoever is on the other end of it.
 */
function title(c: ConversationSummary): string {
  if (c.name) return c.name;
  const names = (c.members ?? [])
    .map((m) => m.name?.trim())
    .filter((n): n is string => Boolean(n));
  if (names.length > 0) {
    return names.length <= 3
      ? names.join(", ")
      : `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;
  }
  const n = c.member_count ?? c.members?.length ?? 0;
  return n ? `Group · ${n} people` : "Conversation";
}

function preview(c: ConversationSummary): string {
  const last = c.last_message;
  if (!last?.content) return "No messages yet";
  if (last.kind === "offer") return `💬 ${last.content}`;
  if (last.kind === "contract") return `📄 ${last.content}`;
  return last.content;
}

function UnreadDot({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-maroon px-1.5 text-[0.65rem] font-bold text-ground dark:bg-gold dark:text-[#2A0C19]">
      {count}
    </span>
  );
}

function initials(name: string): string {
  const words = name.replace(/[’']s\b/g, "").split(/[\s&]+/).filter(Boolean);
  return (words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<MessagesSkeleton />}>
      <Inbox />
    </Suspense>
  );
}

function Inbox() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("c");
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [bundles, setBundles] = useState<BundleDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      window.location.replace(signInUrl(`/messages${window.location.search}`));
    }
  }, [authLoading, user]);

  // The list polls slowly so a message that arrived elsewhere moves its row
  // and bumps its count; the open thread has its own socket and faster poll.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const load = () =>
      listConversations()
        .then((c) => !cancelled && setConversations(c))
        .catch((err) =>
          !cancelled &&
          setError(err instanceof ApiError ? err.message : "Couldn't load your messages."),
        )
        .finally(() => !cancelled && setLoading(false));
    void load();
    // The event names and dates, and — for an older backend whose chats
    // don't name their event — which plan is for which event. Once: neither
    // changes while you read, and without them the chats still show.
    listEvents()
      .then((e) => !cancelled && setEvents(e))
      .catch(() => {});
    listBundles()
      .then((b) => !cancelled && setBundles(b))
      .catch(() => {});
    const poll = setInterval(load, 25000);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [user]);

  // An open chat on a phone hides the tab bar (client-shell.css).
  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-chat-open", Boolean(openId));
    return () => root.removeAttribute("data-chat-open");
  }, [openId]);

  const inbox = useMemo(() => inboxEvents(conversations, events, bundles), [conversations, events, bundles]);
  const place = openId ? placeOf(openId, inbox) : null;
  const single = inbox.length === 1;
  const eventKey = params.get("event") ?? place?.event ?? (single ? inbox[0].key : null);
  const event = inbox.find((e) => e.key === eventKey) ?? null;
  const stepped = event ? needsCategoryStep(event) : false;
  const category = stepped ? (params.get("cat") ?? place?.category ?? null) : null;

  function go(next: { event?: string | null; cat?: string | null; c?: string | null }) {
    const q = new URLSearchParams();
    if (next.event) q.set("event", next.event);
    if (next.cat) q.set("cat", next.cat);
    if (next.c) q.set("c", next.c);
    const qs = q.toString();
    router.push(qs ? `/messages?${qs}` : "/messages");
  }

  if (authLoading || !user || (loading && !openId)) {
    return <MessagesSkeleton />;
  }

  // A link straight to a chat that isn't in the list (yet): show it alone.
  if (openId && !loading && !place) {
    return (
      <div className="mx-auto h-[var(--chat-height)] w-full overflow-hidden desk:w-[min(820px,100%-2rem)] desk:py-4">
        <div className="h-full overflow-hidden desk:rounded-2xl desk:border desk:border-card-edge">
          <ConversationThread conversationId={openId} onBack={() => go({})} backLabel="Back to messages" />
        </div>
      </div>
    );
  }

  if (!openId && conversations.length === 0) {
    return (
      <Page>
        <Heading title="Messages" />
        {error ? <ErrorNote text={error} /> : null}
        <div className="mt-10 text-center">
          <p className="mx-auto max-w-[46ch] text-ink-soft">
            No chats yet. Ask a vendor a question from their page, or send an
            inquiry — either one starts a conversation.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <LinkButton href="/marketplace" variant="ghost">
              Browse vendors
            </LinkButton>
            <LinkButton href="/bundles" variant="ghost">
              My Events
            </LinkButton>
          </div>
        </div>
      </Page>
    );
  }

  // Level 1: one card per event.
  if (!event && !openId) {
    const unread = inbox.reduce((n, e) => n + e.unread, 0);
    return (
      <Page>
        <Heading
          eyebrow="Your inbox"
          title="Messages"
          sub="Choose an event to see your conversations."
          aside={unread > 0 ? <span className="rounded-full bg-maroon/10 px-3 py-1 text-xs font-bold text-maroon dark:bg-gold/15 dark:text-gold">{unread} unread</span> : null}
        />
        {error ? <ErrorNote text={error} /> : null}
        <div className="mt-7 grid gap-3">
          {inbox.map((e) => {
            const chats = e.planChats.length + e.vendorChats.length;
            const when = [eventDates(e.date, e.dateEnd), e.location].filter(Boolean).join(" · ");
            return (
              <button
                key={e.key}
                type="button"
                onClick={() => go({ event: e.key })}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-[18px] border border-card-edge bg-card p-4 text-left transition hover:-translate-y-0.5 hover:border-gold/60 hover:shadow-[0_12px_36px_rgba(67,27,24,0.08)] sm:p-5"
              >
                <span
                  aria-hidden="true"
                  className={`grid size-14 place-items-center rounded-[14px] font-serif text-lg font-bold sm:size-[72px] sm:text-xl ${
                    e.key === NO_EVENT
                      ? "bg-panel text-ink-soft"
                      : "bg-gradient-to-br from-gold/70 to-maroon/80 text-ground"
                  }`}
                >
                  {e.key === NO_EVENT ? "?" : initials(e.name)}
                </span>
                <span className="grid min-w-0 gap-1">
                  <strong className="truncate font-serif text-[1.05rem] text-ink">{e.name}</strong>
                  {when ? <span className="truncate text-sm text-ink-soft">{when}</span> : null}
                  <span className="text-xs text-ink-faint">
                    {e.key === NO_EVENT
                      ? `Questions asked before choosing an event · ${chats} ${chats === 1 ? "conversation" : "conversations"}`
                      : `${chats} ${chats === 1 ? "conversation" : "conversations"}`}
                  </span>
                </span>
                <span className="flex items-center gap-3 text-ink-faint">
                  {e.unread > 0 ? (
                    <span className="rounded-full bg-maroon/10 px-2.5 py-1 text-[0.7rem] font-bold text-maroon max-sm:hidden dark:bg-gold/15 dark:text-gold">
                      {e.unread} unread
                    </span>
                  ) : null}
                  <span className="sm:hidden">
                    <UnreadDot count={e.unread} />
                  </span>
                  <span aria-hidden="true">›</span>
                </span>
              </button>
            );
          })}
        </div>
      </Page>
    );
  }

  if (!event) return <MessagesSkeleton />;

  // Level 2: a big event opens on its categories.
  if (stepped && !category && !openId) {
    return (
      <Page>
        {!single ? <BackLink onClick={() => go({})}>All events</BackLink> : null}
        <EventHeading event={event} />
        <div className="mt-6 grid gap-3">
          <PlanChats event={event} onOpen={(c) => go({ event: event.key, c })} />
          <div className="grid gap-3 sm:grid-cols-2">
            {categoriesIn(event).map((cat) => (
              <button
                key={cat.name}
                type="button"
                onClick={() => go({ event: event.key, cat: cat.name })}
                className="grid min-h-[96px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[15px] border border-card-edge bg-card p-4 text-left transition hover:border-gold/60"
              >
                <span className="grid size-11 place-items-center rounded-[13px] bg-gold/10 text-gold">
                  <CategoryIcon name={iconForCategory(cat.name)} />
                </span>
                <span className="grid min-w-0 gap-0.5">
                  <strong className="truncate font-serif text-ink">{cat.name}</strong>
                  <small className="text-ink-soft">
                    {cat.chats.length} vendor {cat.chats.length === 1 ? "chat" : "chats"}
                  </small>
                </span>
                <span className="flex items-center gap-2.5 text-ink-faint">
                  <UnreadDot count={cat.unread} />
                  <span aria-hidden="true">›</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </Page>
    );
  }

  // Level 3: the chats beside the open one. One screen tall; the list and the
  // thread each scroll on their own. On a phone, one or the other.
  const shown = category ? event.vendorChats.filter((c) => categoryOf(c) === category) : event.vendorChats;
  const back = stepped
    ? { label: "Back to categories", go: () => go({ event: event.key }) }
    : !single
      ? { label: "All events", go: () => go({}) }
      : null;

  return (
    <div className="mx-auto h-[var(--chat-height)] w-full desk:w-[min(1280px,100%-2rem)] desk:py-4">
      <div className="grid h-full overflow-hidden desk:grid-cols-[22rem_minmax(0,1fr)] desk:rounded-2xl desk:border desk:border-card-edge">
        <nav
          aria-label={`${category ?? event.name} conversations`}
          className={`min-h-0 flex-col overflow-y-auto bg-card desk:flex desk:border-r desk:border-card-edge ${openId ? "hidden" : "flex"}`}
        >
          <div className="flex min-h-[76px] items-center gap-3 border-b border-card-edge px-4 py-3">
            {back ? (
              <button
                type="button"
                onClick={back.go}
                aria-label={back.label}
                className="grid size-8 shrink-0 place-items-center rounded-full border border-card-edge text-ink hover:border-gold"
              >
                <span aria-hidden="true">←</span>
              </button>
            ) : null}
            <div className="grid min-w-0 gap-0.5">
              <span className="truncate text-[0.7rem] text-ink-soft">{category ? event.name : eventDates(event.date, event.dateEnd) || "Messages"}</span>
              <h1 className="truncate font-serif text-xl font-bold tracking-[-0.03em] text-ink">{category ?? event.name}</h1>
            </div>
          </div>
          {!category && event.planChats.length > 0 ? (
            <div className="border-b border-card-edge p-3">
              <PlanChats event={event} active={openId} onOpen={(c) => go({ event: event.key, c })} compact />
            </div>
          ) : null}
          {category ? (
            <p className="px-4 pt-3 pb-1 text-xs text-ink-faint">
              {shown.length} vendor {shown.length === 1 ? "conversation" : "conversations"}
            </p>
          ) : null}
          {category
            ? shown.map((c) => (
                <ChatRow key={c.conversation_id} c={c} myId={user?.user_id} active={c.conversation_id === openId} onOpen={() => go({ event: event.key, cat: category, c: c.conversation_id })} />
              ))
            : categoriesIn(event).map((cat) => (
                <section key={cat.name} aria-label={cat.name}>
                  <h2 className="px-4 pt-4 pb-1 text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">{cat.name}</h2>
                  {cat.chats.map((c) => (
                    <ChatRow key={c.conversation_id} c={c} myId={user?.user_id} active={c.conversation_id === openId} onOpen={() => go({ event: event.key, c: c.conversation_id })} />
                  ))}
                </section>
              ))}
          {shown.length === 0 && event.planChats.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink-faint">No conversations here yet.</p>
          ) : null}
        </nav>
        <div className={`min-h-0 min-w-0 ${openId ? "block" : "hidden desk:block"}`}>
          {openId ? (
            <ConversationThread
              key={openId}
              conversationId={openId}
              onBack={() => go({ event: event.key, cat: category })}
              backLabel={`Back to ${category ?? event.name}`}
              backOnPhoneOnly
            />
          ) : (
            <div className="grid h-full place-items-center bg-panel p-8 text-center">
              <div>
                <span className="mx-auto grid size-12 place-items-center rounded-full bg-gold/10 text-gold">
                  <CategoryIcon name="chat" />
                </span>
                <h2 className="mt-3 font-serif text-lg font-bold text-ink">Select a conversation</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Choose {category ? `a ${category.toLowerCase()} vendor` : "a vendor"} to read and reply.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Page({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-[min(1040px,100%-2rem)] py-8 desk:py-10">{children}</div>;
}

function Heading({ eyebrow, title, sub, aside }: { eyebrow?: string; title: string; sub?: string; aside?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className="mt-2 font-serif text-[2rem] font-bold leading-[1.08] tracking-[-0.04em] text-ink desk:text-[3.2rem]">
          {title}
        </h1>
        {sub ? <p className="mt-2 text-ink-soft">{sub}</p> : null}
      </div>
      {aside}
    </header>
  );
}

function EventHeading({ event }: { event: InboxEvent }) {
  const when = [eventDates(event.date, event.dateEnd), event.location].filter(Boolean).join(" · ");
  return (
    <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="eyebrow">Messages for</p>
        <h1 className="mt-2 font-serif text-[1.8rem] font-bold leading-[1.1] tracking-[-0.04em] text-ink desk:text-[2.6rem]">
          {event.name}
        </h1>
        {when ? <p className="mt-1 text-ink-soft">{when}</p> : null}
      </div>
      {event.key !== NO_EVENT && !event.key.startsWith("plan:") ? (
        <Link
          href={`/event?id=${event.key}`}
          className="rounded-full border border-card-edge px-4 py-2 text-sm font-semibold text-maroon hover:border-gold dark:text-gold"
        >
          View your event
        </Link>
      ) : null}
    </header>
  );
}

function BackLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-sm font-semibold text-ink-soft hover:text-ink">
      ← {children}
    </button>
  );
}

function ErrorNote({ text }: { text: string }) {
  return <p className="mt-6 rounded-lg bg-maroon/10 px-3 py-2 text-sm text-maroon dark:text-gold">{text}</p>;
}

/** The plan's group chats, pinned: everyone on the plan, and the vendors'
 *  own. Not a category — they're about the whole event. */
function PlanChats({
  event,
  onOpen,
  active,
  compact,
}: {
  event: InboxEvent;
  onOpen: (conversationId: string) => void;
  active?: string | null;
  compact?: boolean;
}) {
  if (event.planChats.length === 0) return null;
  return (
    <div className="grid gap-2">
      {event.planChats.map((c) => (
        <button
          key={c.conversation_id}
          type="button"
          onClick={() => onOpen(c.conversation_id)}
          className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-[13px] border border-dashed border-card-edge text-left transition hover:border-gold/60 ${
            compact ? "p-2.5" : "bg-panel p-3.5"
          } ${active === c.conversation_id ? "border-gold bg-panel" : ""}`}
        >
          <span className="grid size-9 place-items-center rounded-full bg-maroon text-[0.7rem] font-bold text-ground dark:bg-gold dark:text-[#2A0C19]">
            All
          </span>
          <span className="grid min-w-0">
            <strong className="truncate text-sm text-ink">
              {c.type === "vendors_only" ? "Your vendors, together" : "Everyone on this plan"}
            </strong>
            <span className="truncate text-xs text-ink-soft">
              {title(c)} · {c.member_count ?? c.members?.length ?? 0} people
            </span>
          </span>
          <UnreadDot count={c.unread_count ?? 0} />
        </button>
      ))}
    </div>
  );
}

function ChatRow({
  c,
  myId,
  active,
  onOpen,
}: {
  c: ConversationSummary;
  myId?: string;
  active: boolean;
  onOpen: () => void;
}) {
  const unread = c.unread_count ?? 0;
  // The vendor's own photo when the chat has one, not just their initial
  // (staging walkthrough #21).
  const photo = c.members?.find((m) => m.user_id !== myId && m.pfp_url)?.pfp_url ?? null;
  const stage = knownLabel(c.label);
  const name = title(c);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "true" : undefined}
      className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t border-card-edge px-4 py-3.5 text-left transition first:border-t-0 hover:bg-panel ${
        active ? "bg-panel shadow-[inset_3px_0_0_var(--color-gold)]" : ""
      }`}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="size-9 rounded-full object-cover" />
      ) : (
        <span className="grid size-9 place-items-center rounded-full bg-gold/15 font-serif text-sm font-bold text-ink">
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="grid min-w-0 gap-0.5">
        <span className="flex min-w-0 items-baseline justify-between gap-2">
          <strong className="truncate text-sm text-ink">{name}</strong>
          <time className="shrink-0 text-[0.7rem] text-ink-faint">{timeAgo(c.last_message?.created_at)}</time>
        </span>
        {stage ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <StatusPill tone={LABEL_TONE[stage.stage]} dot>
              {LABEL_TEXT[stage.stage]}
            </StatusPill>
            {stage.service_name ? <span className="truncate text-[0.7rem] text-ink-faint">{stage.service_name}</span> : null}
          </span>
        ) : null}
        <span className={`truncate text-xs ${unread > 0 ? "font-medium text-ink" : "text-ink-soft"}`}>{preview(c)}</span>
      </span>
      <UnreadDot count={unread} />
    </button>
  );
}
