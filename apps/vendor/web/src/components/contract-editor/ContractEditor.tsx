"use client";

// The contract editor: the agreement as the couple will read it — a title,
// the parties, the event, what's included, how it's paid, the vendor's own
// terms sections and the signatures — edited in place, in an order the
// vendor chooses (plan step 7b; backend 0067 stores the order). The right
// rail keeps the total and the ways out: send it, copy its link, or keep it
// as a draft. The client gets a link with no account behind it
// (/booking-link; backend DECISIONS.md #13), reads it and signs.
//
// The arithmetic lives in lib/contractDraft, where it's unit-tested. Each
// block of the document is its own component in components/contract-editor;
// this component holds the draft, loads and sends it, and lays the blocks
// out; app/(vendor)/contracts/new and contracts/template render it.
//
// ?lead=<id> starts from a lead and converts it on send (or copy — either
// moves it to Negotiation). ?edit=<booking_id> reopens an unsigned contract;
// saving a sent one bumps its revision, so a client who had the old one open
// has to review the new one before signing.
//
// A draft saves itself (2026-11-14, backend DECISIONS #49): see "Autosave"
// below. The first save turns a lead into the draft and moves the address to
// ?edit=<id>, so it's never lost and reopens from Leads, Messages, Contracts
// or a reload. ?request=<booking_id> accepts a
// signed-in client's marketplace request with this proposal (backend
// DECISIONS #17): when and where are the client's, so those blocks only
// show them. ?template=<id> starts from a saved template.

import { vendorName } from "@jorna/shared/lib/vendorName";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { contractActions } from "@/lib/contractActions";
import { ApiError } from "@jorna/shared/lib/api";
import {
  convertLead,
  countUse,
  createContract,
  getContract,
  getContractProposals,
  getConversation,
  getConversationMessages,
  getCallFindings,
  proposeFromRequest,
  requestInquiryForm,
  sendContract,
  updateContract,
} from "@/lib/jorna";
import { contractTemplates, myLeads, myServices, myVendor, vendorBookings } from "@/lib/vendorData";
import { ContractEditorSkeleton } from "@/components/vendor/ContractSkeletons";
import {
  applyTemplate,
  BLANK,
  canMove,
  templatePriceChanges,
  fitSchedule,
  cancellationClause,
  CANCELLATION_KEY,
  defaultClauses,
  describeWhen,
  emptyDraft,
  fromContract,
  fromRequest,
  insertClause,
  keepRequestedLine,
  layoutOf,
  money,
  moveBlock,
  newKey,
  presetSchedule,
  problemsByStep,
  scheduledCents,
  resizeSchedule,
  toDocument,
  toTemplate,
  totalCents,
  warningsByStep,
  withCancellationSection,
  type ClauseDraft,
  type Draft,
  type InstallmentDraft,
  type SchedulePreset,
  type Step,
} from "@jorna/shared/lib/contractDraft";
import { deleteTemplate, saveEditedTemplate, saveTemplate, templatesOfKind } from "@/lib/contractTemplates";
import { isCompleteLocation } from "@jorna/shared/lib/address";
import { allChoices, packageChoiceId, templateChoices, type TemplateChoice } from "@/lib/templateChoices";
import { clashWith } from "@/lib/dateClash";
import {
  categoryLabel,
  type BlockType,
  type ChangeProposal,
  type Contract,
  type LayoutBlock,
  type SavedContractTemplate,
  type ServiceItem,
  type VendorBooking,
  type VendorDetail,
} from "@/lib/types";
import { Button, Field, LinkButton } from "@jorna/shared/components/ui";
import { CancellationBlock } from "@/components/contract-editor/CancellationBlock";
import { ContractPreview } from "@/components/contract-editor/ContractPreview";
import { DocBlock } from "@/components/contract-editor/DocBlock";
import { EditorMenu } from "@/components/contract-editor/EditorMenu";
import { EventBlock } from "@/components/contract-editor/EventBlock";
import { ItemsBlock } from "@/components/contract-editor/ItemsBlock";
import { PartiesBlock } from "@/components/contract-editor/PartiesBlock";
import { PoliciesBlock } from "@/components/contract-editor/PoliciesBlock";
import { ScheduleBlock } from "@/components/contract-editor/ScheduleBlock";
import { SignatureBlock } from "@/components/contract-editor/SignatureBlock";
import { TermsBlock } from "@/components/contract-editor/TermsBlock";
import { TemplatePicker, type Pick } from "@/components/contract-editor/TemplatePicker";
import { smallButton, todayIso } from "@/components/contract-editor/shared";
import { MentionedInChat } from "@/components/contract-editor/MentionedInChat";
import { findMentions, readSinceInquiry, type ChatMessage } from "@/lib/chatMentions";
import { mentionPatch } from "@/lib/mentionUse";
import { FromTheCall } from "@/components/contract-editor/FromTheCall";
import { findingPatch, agreedPatch, type CallFindings } from "@/lib/callFindings";
import { CALLS_ENABLED } from "@jorna/shared/lib/flags";
import { addSpecialRequest } from "@/lib/specialRequests";
import { SPECIAL_REQUESTS_ENABLED } from "@jorna/shared/lib/flags";

// What a template leaves to each contract made from it.
const TEMPLATE_SKIPS: Step[] = ["client", "event", "review"];

// Where each problem is fixed — the issue list scrolls there.
const STEP_BLOCK: Record<Step, BlockType> = {
  client: "parties",
  event: "event",
  items: "items",
  payments: "schedule",
  terms: "terms",
  review: "signature",
};

// Suggested sections a vendor can drop in with one tap. Only a start — the
// text is theirs to edit, and the backend stores whatever they send. A number
// we don't know is left as a blank to fill in (BLANK), never made up: Travel
// used to promise 30 miles and $0.75 a mile whatever the vendor's profile said.
// Cancellation isn't here: it carries the window (addCancellation).
function clauseIdeas(vendor: VendorDetail | null): Omit<ClauseDraft, "key">[] {
  const miles = vendor?.travel_radius_miles ?? BLANK;
  return [
    { title: "Equipment & power", body: "We bring all our own equipment. The venue provides standard power within 50 feet." },
    { title: "Travel", body: `Travel within ${miles} miles is included. Beyond that, travel is billed at $${BLANK} per mile.` },
    { title: "Meals", body: "A hot meal and a place to eat for each member of our team on site for more than five hours." },
    { title: "Changes", body: "Date or scope changes are subject to availability and may change the price." },
  ];
}

/**
 * The payment plan the vendor hasn't touched yet: their usual deposit (the
 * first package's own, else their default, else half) and the balance, on
 * the current total. It follows the total until they edit the plan — the old
 * step builder got the same effect by drafting it on arrival at Payments.
 */
function usualSchedule(draft: Draft, services: ServiceItem[], vendor: VendorDetail | null): InstallmentDraft[] {
  const total = totalCents(draft);
  if (total <= 0) return [];
  const first = services.find((s) => s.service_id === draft.lines.find((l) => l.kind === "package")?.serviceId);
  const pct = first?.deposit_percent ?? vendor?.default_deposit_percent ?? 50;
  // The schedule they set as usual on Contracts → Defaults, if they have;
  // otherwise deposit + balance when they take a deposit.
  const plan = vendor?.default_payment_plan;
  const preset = plan?.preset ?? (pct > 0 && pct < 100 ? "deposit_balance" : "full");
  return fitSchedule(presetSchedule(preset, total, pct > 0 && pct < 100 ? pct : 50, plan?.balance_days_before), draft.dateIso, todayIso());
}

// What the vendor's not-negotiable groups (Contracts → Defaults) keep the
// client from asking to change, by block — so the vendor knows before
// sending, not from the client's side (2026-10-26).
const LOCK_LABEL: Partial<Record<string, { group: "prices" | "event" | "policies" | "clauses"; text: string }>> = {
  items: { group: "prices", text: "prices" },
  event: { group: "event", text: "date, times, venue and guests" },
  schedule: { group: "policies", text: "cancellation and overtime" },
  terms: { group: "clauses", text: "this section stays in" },
};

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error"; message: string }
  | { kind: "needs_package" };

/** Where the draft's autosave stands, under the rail's buttons. */
function SaveStatus({ state }: { state: SaveState }) {
  const text =
    state.kind === "saving"
      ? "Saving…"
      : state.kind === "saved"
        ? `Draft saved · ${new Date(state.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
        : state.kind === "error"
          ? `Couldn't save the draft — trying again. ${state.message}`
          : state.kind === "needs_package"
            ? "Add a package and this draft saves itself."
            : "This saves as a draft as you go.";
  return (
    <p aria-live="polite" className={`text-xs ${state.kind === "error" ? "text-maroon" : "text-ink-faint"}`}>
      {text}
    </p>
  );
}

function readSaved(key: string): { draft: Draft; at: string } | null {
  try {
    const raw = localStorage.getItem(key);
    const saved = raw ? JSON.parse(raw) : null;
    return saved && saved.draft && typeof saved.at === "string" ? saved : null;
  } catch {
    return null;
  }
}

function scrollToBlock(id: string) {
  document.getElementById(`block-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** mode "template" (/contracts/template) edits a template instead of a
 *  contract: no client, event or Send — see the template-mode notes below. */
export function ContractEditor({ mode = "contract" }: { mode?: "contract" | "template" }) {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const leadParam = params.get("lead");
  // A chat's Send contract names its lead when Messages knows it. When it
  // doesn't yet (its Leads list refreshes on a slower timer than the chat),
  // the chat's own open lead is found here, so the contract still starts from
  // the inquiry and converts that lead when it's sent.
  const [threadLeadId, setThreadLeadId] = useState<string | null>(null);
  const leadId = leadParam ?? threadLeadId;
  // Send contract in Messages (backend DECISIONS #48): the thread, and so
  // the client, this contract goes out to.
  const conversationId = params.get("conversation");
  const editId = params.get("edit");
  const wordingOnly = mode === "contract" && Boolean(editId) && params.get("wording") === "1";
  // Revise (backend DECISIONS #23): the client's proposed changes, already
  // in, as the start of the vendor's next version.
  const proposalId = params.get("proposal");
  const requestId = params.get("request");
  // What a new contract starts from (backend DECISIONS #31): a saved
  // template, a package's (built from it, or the vendor's edit of it), or
  // scratch on their usual terms. With none of the three, the first screen
  // asks — whichever way the vendor came in.
  //
  // Template mode (/contracts/template?package= or ?id=) edits that template
  // itself: the same document without the client, the event or Send, saved
  // back to the account. A package's template saved for the first time
  // becomes the vendor's edit of it and stops following the package.
  const isTemplate = mode === "template";
  const templateId = params.get(isTemplate ? "id" : "template");
  const packageId = params.get("package");
  const scratch = params.get("scratch") === "1";
  const choosing = !isTemplate && !editId && !templateId && !packageId && !scratch;
  // A new contract goes to a client's chat, so it starts from a lead, a
  // thread in Messages or a marketplace request — never from nowhere
  // (2026-11-07, backend DECISIONS #48). Editing an existing one is fine.
  const noClient = !isTemplate && !editId && !leadId && !conversationId && !requestId;

  const [vendor, setVendor] = useState<VendorDetail | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [templates, setTemplates] = useState<SavedContractTemplate[]>([]);
  const choices = useMemo(() => templateChoices(services, templates), [services, templates]);
  const [editing, setEditing] = useState<Contract | null>(null);
  const [revising, setRevising] = useState<ChangeProposal | null>(null);
  /** ?proposal= named one that's no longer open. */
  const [staleProposal, setStaleProposal] = useState(false);
  const [request, setRequest] = useState<VendorBooking | null>(null);
  const [bookings, setBookings] = useState<VendorBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // A chat whose client hasn't sent the inquiry form (backend DECISIONS #54):
  // their first name, for the warning. The contract can still be written.
  const [noInquiryFrom, setNoInquiryFrom] = useState<string | null>(null);
  // What the client's inquiry said that the contract has no field for (the
  // event type, their note), and the place as they wrote it, shown above the
  // editor so nothing they asked for is lost on the way.
  // What the chat's messages since the inquiry mention (lib/chatMentions),
  // kept with the thread they were read from.
  const [chatMessages, setChatMessages] = useState<{ conversationId: string; items: ChatMessage[] } | null>(null);
  // A draft reopened from Contracts (?edit=) has no chat in its link: the lead
  // it was converted from knows the thread.
  const [editThread, setEditThread] = useState<string | null>(null);
  const [fromInquiry, setFromInquiry] = useState<{
    firstName: string;
    eventType: string | null;
    note: string | null;
    place: string | null;
  } | null>(null);
  const [inquiryAsk, setInquiryAsk] = useState<{ sent: boolean; error: string | null; busy: boolean }>({
    sent: false,
    error: null,
    busy: false,
  });

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [titleEdited, setTitleEdited] = useState(false);
  /** A whole new draft (a load, a template, Restore, Undo) brings its own
   *  title, or none — so the field follows the generated title again rather
   *  than staying blank from an edit made to the draft it replaced. */
  const replaceDraft = (next: Draft | ((d: Draft) => Draft)) => {
    setDraft(next);
    setTitleEdited(false);
  };
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  /** The template this started from — what Update / Save writes back to. */
  const [startedFrom, setStartedFrom] = useState<TemplateChoice | null>(null);
  const [templateName, setTemplateName] = useState("");
  /** Bumped to load again, after Reset to package. */
  const [reloadKey, setReloadKey] = useState(0);

  const [busy, setBusy] = useState<"send" | "draft" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Contract | null>(null);
  // Work in progress, kept in this browser per page (2026-10-26: leaving the
  // editor lost a whole contract without a word). Offered back on return;
  // forgotten once it's saved or sent.
  const storageKey = `jorna_contract_editor:${mode}:${params.toString()}`;
  const [restore, setRestore] = useState<{ draft: Draft; at: string } | null>(() => readSaved(storageKey));
  const baseline = useRef<string | null>(null);
  const dirty = useRef(false);

  // ── Autosave ──
  // A contract draft saves to the vendor's account as they work: a draft
  // that only lived in this browser was lost to another device, a closed
  // tab, or an early Save as draft the backend refused (no date yet). The
  // first save creates it — a lead turns into it — and moves the address to
  // ?edit=<id> without reloading. A sent contract isn't autosaved: the
  // client may be reading it, so its edits wait for Save changes.
  const [serverDraft, setServerDraft] = useState<Contract | null>(null);
  const serverDraftRef = useRef<Contract | null>(null);
  /** The ?edit= this page moved itself to — not a reason to load again. */
  const adoptedId = useRef<string | null>(null);
  const inflight = useRef<Promise<Contract | null> | null>(null);
  /** The draft and its title as of the last render, for saves that fire later. */
  const latest = useRef<{ draft: Draft; title: string } | null>(null);
  const saveNow = useRef<(() => void) | null>(null);
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });
  // Another unsigned offer holds the date: the backend's words, and a way to
  // send anyway (decision C).
  const [undoDraft, setUndoDraft] = useState<Draft | null>(null);
  // A template's package prices that aren't the package's now (Batch 4).
  const [priceChanges, setPriceChanges] = useState<{ name: string; was: string; now: string }[]>([]);
  const [heldClash, setHeldClash] = useState<{ message: string; mode: "send" | "draft" | "save" } | null>(null);

  // Problems show under the block that has them once the vendor has left it
  // (touched) or pressed Send (showAll) — not while a block is being filled.
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [showAll, setShowAll] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  // The loaded draft is the baseline; anything else is unsaved work.
  useEffect(() => {
    if (!loading && baseline.current === null) baseline.current = JSON.stringify(draft);
  }, [loading, draft]);
  useEffect(() => {
    if (loading || created || baseline.current === null) return;
    dirty.current = JSON.stringify(draft) !== baseline.current;
    if (!dirty.current) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ draft, at: new Date().toISOString() }));
    } catch {
      /* storage blocked — the leave warning still guards it */
    }
  }, [draft, loading, created, storageKey]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const lockedIn = (type: string): string | null => {
    const l = LOCK_LABEL[type];
    return l && vendor?.negotiation_locks?.includes(l.group) ? l.text : null;
  };

  const set = (patch: Partial<Draft>) =>
    setDraft((d) => {
      let next = { ...d, ...patch };
      if (!("schedule" in patch) && ("lines" in patch || "discount" in patch)) {
        // A plan still the editor's (every row weighted) is rebuilt when the
        // package changes, since its deposit % comes from that package; a
        // quantity or discount only resizes it. A typed plan never moves.
        const automatic = d.schedule.length > 0 && d.schedule.every((row) => row.weight);
        const packageOf = (lines: Draft["lines"]) => lines.find((l) => l.kind === "package")?.serviceId;
        next.schedule = !d.schedule.length || (automatic && packageOf(next.lines) !== packageOf(d.lines))
          ? usualSchedule(next, services, vendor)
          : resizeSchedule(d.schedule, totalCents(next));
      }
      // A window (typed, or a package's own) needs its section to show in.
      if ("cancellationDays" in patch) next = withCancellationSection(next);
      return next;
    });

  const setPlan = (schedule: InstallmentDraft[]) => set({ schedule });

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login?next=/contracts/new&role=vendor");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    if (editId && editId === adoptedId.current) return;
    let cancelled = false;
    // Set when this load hands off to the inquiry's package: the next load
    // finishes loading, so the first screen doesn't flash in between.
    let handedOff = false;
    myVendor()
      .then(async (mine) => {
        if (cancelled) return;
        if (!mine) {
          router.replace("/vendor-onboarding");
          return;
        }
        setVendor(mine);
        const [svc, leads, tpl, existing, requests, proposals, thread] = await Promise.all([
          myServices(mine.vendor_id).catch(() => null),
          // Also for a reopened draft: its lead knows the chat it came from.
          leadParam || editId || conversationId ? myLeads().catch(() => null) : Promise.resolve(null),
          contractTemplates().catch(() => [] as SavedContractTemplate[]),
          // The contract being edited is read fresh: an edit starts from what
          // the server has now, not from what this tab saw (lib/vendorData).
          editId ? getContract(editId) : Promise.resolve(null),
          // The vendor's own bookings: the request being accepted, and what
          // a picked date would clash with.
          vendorBookings(mine.vendor_id).catch(() => null),
          editId && proposalId ? getContractProposals(editId).catch(() => null) : Promise.resolve(null),
          // Send contract in Messages: who it's for, to fill in their name.
          conversationId ? getConversation(conversationId).catch(() => null) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        // Private (hidden) packages are exactly what contracts are for;
        // archived ones are retired and the backend refuses them.
        const usable = (svc?.items ?? []).filter((x) => x.status !== "archived");
        setServices(usable);
        setBookings(requests?.items ?? []);
        const agreements = templatesOfKind(tpl, "agreement");
        setTemplates(agreements);
        const offered = allChoices(templateChoices(usable, agreements));

        if (existing) {
          setEditing(existing);
          const fromLead = leads?.items.find((l) => l.converted_booking_id === existing.booking_id)?.conversation_id;
          if (fromLead) setEditThread(fromLead);
          if (existing.contract_status === "draft") {
            serverDraftRef.current = existing;
            setServerDraft(existing);
          }
          const open = proposals?.open_proposal?.proposal_id === proposalId ? proposals?.open_proposal : null;
          if (open) {
            setRevising(open);
            replaceDraft(withCancellationSection(fromContract({ ...existing, ...open.proposed })));
          } else {
            replaceDraft(withCancellationSection(fromContract(existing)));
            if (proposalId) setStaleProposal(true);
          }
          return;
        }
        const asked = requests?.items.find((b) => b.booking_id === requestId) ?? null;
        if (requestId) {
          if (!asked || !["pending", "negotiation_ongoing"].includes(asked.status) || asked.contract_token) {
            setLoadError("This request can't be accepted from here any more — it may already be answered.");
            return;
          }
          setRequest(asked);
        }
        const lead =
          leads?.items.find((l) => l.lead_id === leadParam) ??
          (conversationId && !leadParam && !requestId
            ? leads?.items.find(
                (l) =>
                  l.conversation_id === conversationId &&
                  !l.converted_booking_id &&
                  !l.archived_at &&
                  l.status !== "won" &&
                  l.status !== "lost",
              )
            : undefined);
        if (lead && !leadParam) setThreadLeadId(lead.lead_id);
        // The inquiry named a package: start from it, as Leads' own link does,
        // instead of asking which to start from. Into the URL, like choose(),
        // so a reload or Back keeps it.
        if (choosing && lead?.service_id && offered.some((c) => c.id === packageChoiceId(lead.service_id!))) {
          const next = new URLSearchParams(window.location.search);
          next.set("package", lead.service_id);
          handedOff = true;
          router.replace(`/contracts/new?${next.toString()}`);
          return;
        }
        if (choosing) return;
        const start = asked ? fromRequest(asked, usable.find((s) => s.service_id === asked.service_id)) : emptyDraft();
        start.clauses = defaultClauses(mine).map((c) => ({ ...c, key: newKey() }));
        if (mine.default_cancellation_window_hours != null) {
          start.cancellationDays = String(Math.round(mine.default_cancellation_window_hours / 24));
        }
        if (mine.default_overtime_rate_cents != null) {
          start.overtimeRate = String(mine.default_overtime_rate_cents / 100);
        }
        if (lead) {
          start.clientName = lead.name;
          start.clientEmail = lead.email ?? "";
          start.clientPhone = lead.phone ?? "";
          if (lead.event_date_iso && lead.event_date_iso >= todayIso()) start.dateIso = lead.event_date_iso;
          if (lead.guest_count) start.guestCount = String(lead.guest_count);
          // The times, when the form said; both come together (backend #58).
          if (lead.time_start && lead.time_end) {
            start.timeStart = lead.time_start;
            start.timeEnd = lead.time_end;
          }
          // As much of the place as they gave: "Edison, NJ" fills the city
          // and state, and the venue check at Send asks for the street.
          if (lead.event_location) start.location = lead.event_location;
          const place = lead.event_location && !isCompleteLocation(lead.event_location) ? lead.event_location : null;
          if (lead.event_type || lead.note || place) {
            setFromInquiry({
              firstName: lead.name.split(" ")[0] || lead.name,
              eventType: lead.event_type?.trim() || null,
              note: lead.note?.trim() || null,
              place,
            });
          }
        }
        // A venue's event is at the venue (staging walkthrough #4): its
        // package's address, unless a full address is already in.
        const venue = usable.find(
          (s) => s.service_id === (packageId ?? lead?.service_id) && s.category === "venue" && s.location,
        );
        if (venue?.location && !isCompleteLocation(start.location ?? "")) start.location = venue.location;
        const other = thread?.members?.find((m) => m.user_id !== mine.user_id);
        if (!lead && other?.name) start.clientName = other.name;
        if (thread && thread.has_inquiry === false && !editId && !requestId) {
          setNoInquiryFrom(other?.name?.split(" ")[0] || "This client");
        }
        const picked = packageId
          ? offered.find((c) => c.id === packageChoiceId(packageId))
          : templateId
            ? offered.find((c) => c.templateId === templateId)
            : undefined;
        if (isTemplate && !picked) {
          setLoadError("That template isn't there any more — it may have been deleted, or its package archived.");
          return;
        }
        if (picked) {
          setStartedFrom(picked);
          setTemplateName(picked.name);
          let applied = withCancellationSection(applyTemplate(start, picked.body, usable));
          // The client's own line for the package they asked for, at the
          // quantity they asked.
          if (asked) applied = keepRequestedLine(applied, start, asked.service_id);
          applied.schedule = fitSchedule(applied.schedule, applied.dateIso, todayIso());
          if (!applied.schedule.length) applied.schedule = usualSchedule(applied, usable, mine);
          replaceDraft(applied);
          setPriceChanges(templatePriceChanges(picked.body, usable));
          if (!isTemplate) setTemplateNotice(`Started from “${picked.name}”. Check the items and payments before sending.`);
        } else {
          // A request arrives with its package already in.
          start.schedule = usualSchedule(start, usable, mine);
          replaceDraft(withCancellationSection(start));
        }
      })
      .catch((err) =>
        !cancelled &&
        setLoadError(err instanceof ApiError ? err.message : "Couldn't load your listing."),
      )
      .finally(() => !cancelled && !handedOff && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [user, router, leadParam, conversationId, editId, proposalId, requestId, templateId, packageId, choosing, isTemplate, reloadKey]);

  // The chat this contract is for, read once for what it mentions. Only for
  // a contract still being written: a sent one changes by addendum.
  const chatId = conversationId ?? editThread;
  useEffect(() => {
    if (!chatId || isTemplate || !user) return;
    let cancelled = false;
    readSinceInquiry((offset, limit) => getConversationMessages(chatId, { limit, offset }))
      .then((items) => !cancelled && setChatMessages({ conversationId: chatId, items }))
      .catch(() => {
        /* the editor works the same without it */
      });
    return () => {
      cancelled = true;
    };
  }, [chatId, isTemplate, user]);

  // What the chat's calls said (voice calls step 6), kept with the chat it's for.
  const [callFindings, setCallFindings] = useState<{ conversationId: string; data: CallFindings } | null>(null);
  useEffect(() => {
    if (!CALLS_ENABLED || !chatId || isTemplate || !user) return;
    let cancelled = false;
    getCallFindings(chatId)
      .then((data) => !cancelled && setCallFindings({ conversationId: chatId, data }))
      .catch(() => {
        /* no calls, or calls are off: the editor works the same */
      });
    return () => {
      cancelled = true;
    };
  }, [chatId, isTemplate, user]);
  const fromCalls = callFindings && callFindings.conversationId === chatId ? callFindings.data : null;

  // Worked out with the vendor's add-ons, so a message naming one can add it.
  const mentioned = useMemo(() => {
    if (!chatMessages || chatMessages.conversationId !== chatId) return null;
    const addons = services.flatMap((s) => (s.add_ons ?? []).filter((a) => a.id).map((a) => ({ id: a.id!, name: a.name })));
    return findMentions(chatMessages.items, todayIso(), addons);
  }, [chatMessages, chatId, services]);

  // A template has no client or event yet; those are each contract's.
  const issues = useMemo(
    () =>
      problemsByStep(draft, todayIso(), editing?.location ?? request?.location).filter(
        (i) => !isTemplate || !TEMPLATE_SKIPS.includes(i.step),
      ),
    [draft, isTemplate, editing, request],
  );
  const notes = useMemo(
    () => warningsByStep(draft).filter((n) => !isTemplate || !TEMPLATE_SKIPS.includes(n.step)),
    [draft, isTemplate],
  );
  const cancellation = cancellationClause(draft);
  // The hold's own problem shows under its field in the rail.
  const holdIssue = issues.find((i) => i.step === "review")?.message ?? null;
  const clashing = useMemo(
    () =>
      clashWith(
        bookings,
        {
          dateIso: request?.date_iso ?? draft.dateIso,
          dateEnd: request ? request.date_end : draft.multiDay ? draft.dateEnd : null,
          timeStart: request?.time_start ?? draft.timeStart,
          timeEnd: request?.time_end ?? draft.timeEnd,
        },
        { exclude: editing?.booking_id ?? request?.booking_id },
      ),
    [bookings, request, editing, draft.dateIso, draft.dateEnd, draft.multiDay, draft.timeStart, draft.timeEnd],
  );
  // An unsigned offer only holds the date; sending over it is allowed once
  // the vendor says so, and whoever signs first books it (decision C).
  const heldOnly = Boolean(
    clashing?.contract_token && !clashing.signed_at && (clashing.contract_status === "sent" || clashing.contract_status === "viewed"),
  );
  const clashWho = clashing?.client_name || clashing?.guest_name || "another client";
  const clash = clashing
    ? heldOnly
      ? `${clashWho} has this date held${
          clashing.hold_expires_at
            ? ` until ${new Date(clashing.hold_expires_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
            : ""
        } (${describeWhen(clashing.date_iso, clashing.date_end, clashing.time_start, clashing.time_end)}). You can still send this — whoever signs first books it.`
      : `You're already booked then: ${clashWho}, ${describeWhen(clashing.date_iso, clashing.date_end, clashing.time_start, clashing.time_end)}. Pick another date or time — this one can't be sent.`
    : null;
  const total = totalCents(draft);
  const layout = layoutOf(draft);
  // The parties and the event are each contract's own, so a template doesn't
  // show them; they keep their place in its order.
  const shownLayout = isTemplate ? layout.filter((b) => b.type !== "parties" && b.type !== "event") : layout;
  const editingActions = editing ? contractActions(editing) : null;
  const locked = Boolean(editing && !editingActions?.editHref);
  const legacyRevision = Boolean(editing && !editing.negotiation && revising?.status === "open" && revising.proposal_id === proposalId);
  // Once sent, terms change in the negotiation; "Edit wording only" still
  // opens this editor for the wording, titles and new sections. The backend
  // refuses a save that moves an agreed term and says to negotiate it.
  const negotiationOnly = editing && editing.contract_status !== "draft" && !legacyRevision && !wordingOnly;
  const firstPackage = draft.lines.find((l) => l.kind === "package")?.name;
  // With the client's name, so two contracts from one package can be told
  // apart in the list (2026-10-26: two "test agreement"s side by side).
  const baseTitle = `${firstPackage || (vendor?.category ? categoryLabel(vendor.subcategory || vendor.category) : "Services")} agreement`;
  const client = (request?.client_name || draft.clientName).trim();
  // The event they asked about, when the inquiry said: "Meera Patel's
  // Sangeet — Reception set agreement".
  const eventType = fromInquiry?.eventType;
  const defaultTitle = client
    ? `${eventType ? `${client}'s ${eventType}` : client} — ${baseTitle}`
    : eventType
      ? `${eventType} — ${baseTitle}`
      : baseTitle;
  // The generated title is real text in the field, not a placeholder, so the
  // vendor can edit it in place. It follows the package and client until
  // they type; after that an emptied field stays empty (and saves as the
  // generated title).
  const shownTitle = titleEdited || draft.title ? draft.title : defaultTitle;

  const draftEdit = editing?.contract_status === "draft";
  // A marketplace request becomes a proposal on send and has no draft of its
  // own; a sent contract and a template save when told to.
  const autosaveOn = !wordingOnly && !locked && !isTemplate && !requestId && !revising && (editing ? draftEdit : !choosing);

  async function persist(): Promise<Contract | null> {
    while (inflight.current) await inflight.current.catch(() => null);
    const now = latest.current;
    if (!now) return serverDraftRef.current;
    // Booking.service_id can't be empty: a draft needs one of the vendor's
    // packages before the server will keep it (backend DECISIONS #49).
    if (!now.draft.lines.some((l) => l.kind === "package" && l.serviceId)) {
      setSaveState({ kind: "needs_package" });
      return serverDraftRef.current;
    }
    const snapshot = JSON.stringify(now.draft);
    if (serverDraftRef.current && snapshot === baseline.current) return serverDraftRef.current;
    const body = { ...toDocument(now.draft), document_title: now.title };
    const run = (async () => {
      setSaveState({ kind: "saving" });
      const existing = serverDraftRef.current;
      let result: Contract;
      if (existing) {
        result = await updateContract(existing.booking_id, body);
      } else {
        const input = {
          ...body,
          draft: true,
          hold_days: Number(now.draft.holdDays) > 0 ? Number(now.draft.holdDays) : null,
          ...(conversationId ? { conversation_id: conversationId } : {}),
        };
        result = leadId ? await convertLead(leadId, input) : await createContract(input);
        adoptedId.current = result.booking_id;
        forgetSaved();
        window.history.replaceState(null, "", `?edit=${encodeURIComponent(result.booking_id)}`);
      }
      serverDraftRef.current = result;
      setServerDraft(result);
      baseline.current = snapshot;
      dirty.current = JSON.stringify(latest.current?.draft) !== snapshot;
      if (!dirty.current) forgetSaved();
      setSaveState({ kind: "saved", at: new Date().toISOString() });
      return result;
    })();
    inflight.current = run;
    try {
      return await run;
    } catch (err) {
      setSaveState({ kind: "error", message: err instanceof ApiError ? err.message : "" });
      throw err;
    } finally {
      if (inflight.current === run) inflight.current = null;
    }
  }

  // Kept current after every render, for timers and the unmount below.
  useEffect(() => {
    latest.current = { draft, title: draft.title.trim() || defaultTitle };
    saveNow.current = autosaveOn && !created ? () => void persist().catch(() => {}) : null;
  });
  // A second and a half after the vendor stops — not before they've changed
  // anything, so opening the editor to look doesn't leave a draft behind.
  useEffect(() => {
    if (!autosaveOn || loading || created || baseline.current === null) return;
    if (JSON.stringify(draft) === baseline.current) return;
    const t = setTimeout(() => saveNow.current?.(), 1500);
    return () => clearTimeout(t);
  }, [draft, autosaveOn, loading, created]);
  useEffect(() => {
    if (saveState.kind !== "error") return;
    const t = setTimeout(() => saveNow.current?.(), 10_000);
    return () => clearTimeout(t);
  }, [saveState]);
  // Leaving for another page in the app: whatever's waiting goes now.
  useEffect(
    () => () => {
      if (dirty.current) saveNow.current?.();
    },
    [],
  );
  const businessName = vendorName(vendor, "Your business");
  // Warnings beside Send, never blocks (staging walkthrough #6, #7): a venue
  // package that holds fewer guests than the contract says, and a vendor
  // paid off-platform with nowhere yet to be paid.
  const overCapacity = (() => {
    const guests = Number(draft.guestCount);
    if (!guests) return null;
    for (const line of draft.lines) {
      const pkg = line.serviceId ? services.find((s) => s.service_id === line.serviceId) : undefined;
      const capacity = Number(pkg?.attributes?.capacity);
      if (pkg && capacity > 0 && guests > capacity) return { name: pkg.name, capacity, guests };
    }
    return null;
  })();
  const noPaymentDetails =
    vendor?.payment_method !== "stripe" && !vendor?.venmo_handle?.trim() && !vendor?.zelle_contact?.trim();

  /** This block's problems. A terms problem belongs only to the section it's
   *  about: the one missing a title or text, or the one it names. */
  const issuesFor = (b: LayoutBlock): string[] => {
    const clause = b.type === "terms" ? draft.clauses.find((c) => c.key === b.id) : undefined;
    return issues
      .filter((i) => {
        if (i.step === "review" || STEP_BLOCK[i.step] !== b.type) return false;
        if (!clause) return true;
        if (i.message.startsWith("Every clause")) {
          const bodyOptional = clause === cancellation && Boolean(draft.cancellationDays.trim());
          return !clause.title.trim() || (!clause.body.trim() && !bodyOptional);
        }
        return i.message.includes(`“${clause.title.trim() || "a section"}”`);
      })
      .map((i) => i.message);
  };
  const notesFor = (b: LayoutBlock): string[] => notes.filter((n) => STEP_BLOCK[n.step] === b.type).map((n) => n.message);

  /** Show every problem and take the vendor to the first. */
  function showProblems() {
    setShowAll(true);
    const first = layout.find((b) => issuesFor(b).length > 0);
    if (first) scrollToBlock(first.id);
  }

  // ── Payments ──

  /** The deposit a preset starts from: the first package's own, else the
   *  vendor's default, else half. */
  function defaultDepositPercent(): number {
    const first = services.find((s) => s.service_id === draft.lines.find((l) => l.kind === "package")?.serviceId);
    return first?.deposit_percent ?? vendor?.default_deposit_percent ?? 50;
  }

  function applyPreset(preset: SchedulePreset) {
    const plan = presetSchedule(preset, total, defaultDepositPercent(), vendor?.default_payment_plan?.balance_days_before);
    const fitted = fitSchedule(plan, draft.dateIso, todayIso());
    setPlan(fitted);
    // Say so, rather than leave a date the vendor didn't pick unexplained.
    if (fitted !== plan) setTemplateNotice("Moved a payment so it falls before the event — check its date.");
  }

  // ── Terms ──

  function updateClause(key: string, patch: Partial<ClauseDraft>) {
    set({ clauses: draft.clauses.map((c) => (c.key === key ? { ...c, ...patch } : c)) });
  }

  function addSection(idea: Omit<ClauseDraft, "key"> = { title: "", body: "" }, at?: number) {
    setDraft((d) => ({ ...d, ...insertClause(d, idea, at) }));
  }

  /** The Cancellation section, with a 30-day window to start from. */
  function addCancellation() {
    setDraft((d) =>
      cancellationClause(d)
        ? d
        : { ...d, cancellationDays: d.cancellationDays || "30", ...insertClause(d, { title: "Cancellation", body: "" }, undefined, CANCELLATION_KEY) },
    );
  }

  function removeSection(key: string) {
    setDraft((d) => {
      const gone = d.clauses.find((x) => x.key === key);
      return {
        ...d,
        clauses: d.clauses.filter((x) => x.key !== key),
        // The window goes with its section.
        ...(gone && gone === cancellationClause(d) ? { cancellationDays: "" } : {}),
      };
    });
  }

  // ── Templates ──

  /** The first screen's choice, into the URL: the load reads it from there,
   *  so a reload or Back keeps it. */
  function choose(pick: Pick) {
    const next = new URLSearchParams(params.toString());
    if ("package" in pick) next.set("package", pick.package);
    else if ("template" in pick) next.set("template", pick.template);
    else next.set("scratch", "1");
    setLoading(true);
    router.replace(`/contracts/new?${next.toString()}`);
  }

  /** The ⋯ menu's "Start from a template", over what's already typed. */
  function pickTemplate(id: string) {
    const t: TemplateChoice | undefined = allChoices(choices).find((c) => c.id === id);
    if (!t) return;
    setStartedFrom(t);
    const body = t.body;
    // A template replaces items, sections and payments; keep what was there
    // so it can come back (2026-10-26: typed lines vanished with no undo).
    setUndoDraft(draft);
    setPriceChanges(templatePriceChanges(body, services));
    replaceDraft((d) => {
      const applied = applyTemplate(d, body, services);
      applied.schedule = fitSchedule(applied.schedule, applied.dateIso, todayIso());
      return !applied.schedule.length ? { ...applied, schedule: usualSchedule(applied, services, vendor) } : applied;
    });
    setTemplateNotice(`Loaded “${t.name}” over what you had. Check the items and payments before sending.`);
  }

  /** Write this document back to the template it started from — the
   *  template editor's Save, and the contract editor's ⋯ Update. A package's
   *  template saved for the first time becomes the vendor's edit of it. */
  async function writeTemplate(name: string): Promise<boolean> {
    if (!startedFrom) return false;
    setBusy("save");
    setError(null);
    try {
      const saved = await saveEditedTemplate(
        { templateId: startedFrom.templateId, serviceId: startedFrom.serviceId },
        name.trim() || startedFrom.name,
        toTemplate(draft, services),
      );
      setTemplates((prev) => [...prev.filter((t) => t.template_id !== saved.template_id), saved]);
      setStartedFrom({ ...startedFrom, name: saved.name, templateId: saved.template_id, edited: Boolean(startedFrom.serviceId) });
      setTemplateName(saved.name);
      setTemplateNotice(
        isTemplate
          ? `Saved. Contracts you start from “${saved.name}” begin like this.`
          : `Updated “${saved.name}” — contracts you start from it begin like this one.`,
      );
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save the template.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** Back to the template built from the package: drop the vendor's edit. */
  async function resetToPackage() {
    if (!startedFrom?.templateId || !startedFrom.serviceId) return;
    setBusy("save");
    setError(null);
    try {
      await deleteTemplate(startedFrom.templateId);
      setTemplateNotice("Back to the package's own template — it follows the package again.");
      setLoading(true);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't reset the template.");
    } finally {
      setBusy(null);
    }
  }

  async function saveAsTemplate(name: string): Promise<boolean> {
    try {
      const t = await saveTemplate(name, toTemplate(draft, services));
      setTemplates((prev) => [...prev, t].sort((a, b) => a.name.localeCompare(b.name)));
      setTemplateNotice(`Saved “${t.name}” to your templates.`);
      return true;
    } catch (err) {
      setTemplateNotice(err instanceof ApiError ? err.message : "Couldn't save the template.");
      return false;
    }
  }

  // ── Send / copy / save ──

  function forgetSaved() {
    dirty.current = false;
    try {
      localStorage.removeItem(storageKey);
    } catch {
      /* storage blocked — nothing was kept */
    }
  }

  async function submit(mode: "send" | "draft" | "save", allowHeld = false) {
    if (locked || negotiationOnly) return;
    setHeldClash(null);
    if (mode !== "draft" && issues.length) {
      showProblems();
      return;
    }
    setBusy(mode);
    setError(null);
    try {
      const doc = { ...toDocument(draft), document_title: draft.title.trim() || (isTemplate ? null : defaultTitle) };
      const held = allowHeld ? { allow_held_clash: true } : {};
      if (mode === "save" && editing) {
        await updateContract(editing.booking_id, revising ? { ...doc, ...held, proposal_id: revising.proposal_id } : { ...doc, ...held });
        forgetSaved();
        router.push(`/contracts/view?id=${editing.booking_id}`);
        return;
      }
      let result: Contract;
      if (autosaveOn && (mode === "draft" || serverDraftRef.current)) {
        // The draft that's already saved is the one sent, or kept — never a
        // second contract beside it.
        const saved = await persist();
        if (!saved) {
          setError("Add a package — a draft saves once it has one.");
          return;
        }
        result =
          mode === "draft"
            ? saved
            : await sendContract(saved.booking_id, {
                holdDays: Number(draft.holdDays) > 0 ? Number(draft.holdDays) : undefined,
                allowHeldClash: allowHeld,
              });
      } else if (request) {
        result = await proposeFromRequest(request.booking_id, {
          line_items: doc.line_items,
          discount_cents: doc.discount_cents,
          payment_schedule: doc.payment_schedule,
          terms_clauses: doc.terms_clauses,
          document_title: doc.document_title,
          document_layout: doc.document_layout,
          cancellation_window_hours: doc.cancellation_window_hours,
          overtime_rate_cents: doc.overtime_rate_cents,
          hold_days: Number(draft.holdDays) > 0 ? Number(draft.holdDays) : null,
        });
      } else {
        const input = {
          ...doc,
          draft: mode === "draft",
          hold_days: Number(draft.holdDays) > 0 ? Number(draft.holdDays) : null,
          ...(conversationId ? { conversation_id: conversationId } : {}),
          ...held,
        };
        result = leadId ? await convertLead(leadId, input) : await createContract(input);
      }
      forgetSaved();
      setCreated(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && /has this date held/.test(err.message)) {
        setHeldClash({ message: err.message, mode });
        return;
      }
      setError(err instanceof ApiError ? err.message : "Couldn't save the contract.");
    } finally {
      setBusy(null);
    }
  }

  if (authLoading || !user || loading) {
    return <ContractEditorSkeleton />;
  }

  if (noClient) {
    return (
      <div className="mx-auto w-[min(560px,100%-2rem)] py-20 text-center">
        <h1 className="serif text-3xl text-maroon dark:text-gold">Send contracts from your client&apos;s chat</h1>
        <p className="mt-3 text-ink-soft">
          Every contract goes to a client on Jorna. Open their chat in Messages and use Send contract, or start one from
          their lead.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <LinkButton href="/messages">Open Messages</LinkButton>
          <LinkButton href="/leads" variant="ghost">
            Go to Leads
          </LinkButton>
        </div>
      </div>
    );
  }

  if (loadError || !vendor) {
    return (
      <div className="py-20 text-center">
        <p role="alert" className="text-ink-soft">{loadError ?? "Couldn't load your listing."}</p>
      </div>
    );
  }

  if (choosing) {
    return (
      <TemplatePicker
        packages={choices.packages}
        saved={choices.saved}
        requested={request ? { serviceId: request.service_id ?? null, clientName: request.client_name ?? null } : null}
        heading={request ? `Accept ${request.client_name ? `${request.client_name}'s` : "this"} request` : "Send a contract"}
        backHref={request || leadId ? "/leads" : conversationId ? `/messages?id=${encodeURIComponent(conversationId)}` : "/contracts"}
        backLabel={request || leadId ? "Back to Leads" : conversationId ? "Back to chat" : "All contracts"}
        onPick={choose}
      />
    );
  }

  if (locked && editing) {
    return (
      <div className="mx-auto w-[min(560px,100%-2rem)] py-20 text-center">
        <h1 className="serif text-3xl text-maroon dark:text-gold">This contract can&apos;t be edited</h1>
        <p className="mt-3 text-ink-soft">
          {editing.signed_at
            ? "It's signed — a signed agreement doesn't change. Add an addendum to it instead."
            : editing.contract_status === "awaiting_vendor"
              ? "Your client has signed. Review the contract to sign or decline it."
              : "This contract is closed."}
        </p>
        <LinkButton href={`/contracts/view?id=${editing.booking_id}`} className="mt-6">
          Back to the contract
        </LinkButton>
      </div>
    );
  }

  if (negotiationOnly) {
    return (
      <div className="mx-auto w-[min(560px,100%-2rem)] py-20 text-center">
        <h1 className="serif text-3xl text-maroon dark:text-gold">Edit through negotiation</h1>
        <LinkButton href={editingActions?.editHref ?? "/contracts"} className="mt-6">
          Open negotiation
        </LinkButton>
      </div>
    );
  }

  if (created) {
    const isDraft = created.contract_status === "draft";
    // Only what the backend says actually happened (email_sent), never what
    // the vendor asked for.
    const emailFailed = !isDraft && created.email_sent === false;
    const who = created.guest_name || "your client";
    return (
      <div className="mx-auto w-[min(640px,100%-2rem)]">
        <div className="text-center">
          <p className="eyebrow">{isDraft ? "Draft saved" : "Contract sent"}</p>
          <h1 className="serif mt-3 text-4xl text-maroon dark:text-gold">
            {isDraft ? "Saved as a draft" : "Sent in your chat"}
          </h1>
          <p className="mt-3 text-ink-soft">
            {isDraft
              ? "It isn't holding your date until you send it."
              : emailFailed
                ? `It's in your chat with ${who}. We couldn't email them about it, so they'll see it next time they open Jorna.`
                : `It's in your chat with ${who}, and we've emailed them to open it there. They review and sign in their Jorna account.`}
          </p>
          {!isDraft && created.hold_expires_at ? (
            <p className="mt-2 text-sm text-ink-faint">
              Your date is held for them until{" "}
              {new Date(created.hold_expires_at).toLocaleDateString(undefined, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
              . If they haven&apos;t signed by then, it opens up again — you can resend from
              Contracts.
            </p>
          ) : null}
        </div>
        {!isDraft && conversationId ? (
          <div className="mt-6 flex justify-center">
            <LinkButton href={`/messages?id=${conversationId}`}>Back to the chat</LinkButton>
          </div>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-4">
          <LinkButton href={`/contracts/view?id=${created.booking_id}`} variant="ghost">
            View contract
          </LinkButton>
          <LinkButton href="/contracts" variant="ghost">
            All contracts
          </LinkButton>
        </div>
      </div>
    );
  }

  const scheduled = scheduledCents(draft);
  const vendorCategory = vendor.category ? categoryLabel(vendor.subcategory || vendor.category) : null;

  function renderBlock(b: LayoutBlock) {
    switch (b.type) {
      case "parties":
        return <PartiesBlock vendorName={businessName} vendorCategory={vendorCategory} draft={draft} set={set} request={request} />;
      case "event":
        return <EventBlock draft={draft} set={set} request={request} clash={clash} />;
      case "items":
        return <ItemsBlock draft={draft} set={set} services={services} total={total} />;
      case "schedule":
        return (
          <>
            <ScheduleBlock draft={draft} total={total} setPlan={setPlan} onPreset={applyPreset} />
            <PoliciesBlock draft={draft} set={set} />
          </>
        );
      case "terms": {
        const c = draft.clauses.find((x) => x.key === b.id);
        if (c && c === cancellation) {
          return <CancellationBlock clause={c} draft={draft} set={set} onChange={(patch) => updateClause(c.key, patch)} />;
        }
        return c ? <TermsBlock clause={c} onChange={(patch) => updateClause(c.key, patch)} /> : null;
      }
      case "signature":
        return <SignatureBlock clientName={clientName} vendorName={businessName} />;
    }
  }

  const sendLabel = request ? "Accept & send in chat" : "Send in chat";
  // Contracts go out in the client's chat (backend DECISIONS #48), so a new
  // one needs a client to send to: a request, a lead, or a thread.
  const canSend = Boolean(request || leadId || conversationId || serverDraft);
  const holdDays = Number(draft.holdDays) > 0 ? Number(draft.holdDays) : vendor.contract_hold_days ?? 7;
  const holdDaysLabel = `${holdDays} day${holdDays === 1 ? "" : "s"}, or until the event if that's sooner`;
  const clientName = request?.client_name || draft.clientName || "Client";
  const primary = isTemplate
    ? { label: busy === "save" ? "Saving…" : "Save template", run: () => void writeTemplate(templateName) }
    : editing && !draftEdit
    ? { label: busy === "save" ? "Saving…" : revising ? "Send new version" : "Save changes", run: () => submit("save") }
    : canSend
    ? { label: busy === "send" ? "Sending…" : sendLabel, run: () => submit("send") }
    : { label: busy === "draft" ? "Saving…" : "Save as draft", run: () => submit("draft") };

  return (
    <div className="pb-24 lg:pb-0">
      <header className="mb-6">
        <Link
          href={editing ? `/contracts/view?id=${editing.booking_id}` : request || leadId ? "/leads" : conversationId ? `/messages?id=${encodeURIComponent(conversationId)}` : "/contracts"}
          className="eyebrow hover:text-gold"
        >
          ← {editing ? "Back to the contract" : request || leadId ? "Back to Leads" : conversationId ? "Back to chat" : "All contracts"}
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <h1 className="serif text-3xl text-maroon dark:text-gold">
            {isTemplate ? "Edit template" : revising ? "Revise the contract" : draftEdit ? "Edit draft" : editing ? "Edit contract" : request ? `Accept ${request.client_name ? `${request.client_name}'s` : "this"} request` : "New contract"}
          </h1>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={() => setPreviewing(true)}>
              Preview as client
            </Button>
            {isTemplate ? null : (
              <EditorMenu
                templates={allChoices(choices).map((c) => ({ id: c.id, name: c.name }))}
                canPick={!editing}
                onPick={pickTemplate}
                onSave={saveAsTemplate}
                updating={!editing && startedFrom ? startedFrom.name : null}
                onUpdate={() => writeTemplate(startedFrom?.name ?? "")}
              />
            )}
          </div>
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          {isTemplate
            ? startedFrom?.serviceId
              ? startedFrom.edited
                ? "Your version of this package's contract. It no longer follows the package — reset it to go back."
                : "Built from the package and your defaults, so it follows the package's price and details. Saving makes it yours."
              : "Every contract you start from this template begins like this. The client and event are filled in on each one."
            : revising
            ? `${editing?.guest_name || "Your client"}'s proposed changes are already in. Keep what you like, change the rest — saving sends this version to them and restarts your hold.`
            : request
            ? `Set what's included, the payment plan and your terms. They sign on a link we email them. Sending holds the date for ${holdDaysLabel}.`
            : editing
              ? editing.contract_status === "draft"
                ? "It's still a draft — nothing has gone to your client."
                : "Your client will see the new version. If they had it open, they'll need to review it again before signing."
              : "Write it the way your client will read it. Each section's ⋯ moves it or adds one below."}
        </p>
        {priceChanges.length ? (
          <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gold/10 px-3 py-2 text-sm text-ink-soft">
            <span>
              {priceChanges.map((c) => `${c.name} is now $${Number(c.now).toLocaleString()} — this template has $${Number(c.was).toLocaleString()}`).join("; ")}.
            </span>
            <span className="flex gap-3">
              <button
                type="button"
                className="font-semibold text-gold hover:underline"
                onClick={() => {
                  const now = new Map(priceChanges.map((c) => [c.name, c.now]));
                  setDraft((d) => ({
                    ...d,
                    lines: d.lines.map((l) => (l.kind === "package" && now.has(l.name) ? { ...l, price: now.get(l.name)! } : l)),
                  }));
                  setPriceChanges([]);
                }}
              >
                Use today&apos;s price
              </button>
              <button type="button" className="text-ink-faint hover:text-ink" onClick={() => setPriceChanges([])}>
                Keep the template&apos;s
              </button>
            </span>
          </div>
        ) : null}
        {restore && !loading ? (
          <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gold/10 px-3 py-2 text-sm text-ink-soft">
            <span>
              You have unsaved changes from{" "}
              {new Date(restore.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.
            </span>
            <span className="flex gap-3">
              <button
                type="button"
                className="font-semibold text-gold hover:underline"
                onClick={() => {
                  replaceDraft(restore.draft);
                  setRestore(null);
                }}
              >
                Restore them
              </button>
              <button
                type="button"
                className="text-ink-faint hover:text-ink"
                onClick={() => {
                  forgetSaved();
                  setRestore(null);
                }}
              >
                Discard
              </button>
            </span>
          </div>
        ) : null}
        {templateNotice ? (
          <p role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel px-3 py-2 text-sm text-ink-soft">
            <span>{templateNotice}</span>
            {undoDraft ? (
              <button
                type="button"
                className="font-semibold text-gold hover:underline"
                onClick={() => {
                  replaceDraft(undoDraft);
                  setUndoDraft(null);
                  setTemplateNotice("Back to what you had.");
                }}
              >
                Undo
              </button>
            ) : null}
          </p>
        ) : null}
        {staleProposal ? (
          <p role="status" className="mt-3 rounded-lg bg-panel px-3 py-2 text-sm text-ink-soft">
            That proposal has already been answered, so this is the contract as it stands.
          </p>
        ) : null}
        {fromInquiry && !editing ? (
          <div role="note" className="mt-3 rounded-lg bg-panel px-3 py-3 text-sm text-ink-soft">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">
              From {fromInquiry.firstName}&apos;s inquiry
            </p>
            {fromInquiry.eventType ? (
              <p className="mt-1">
                <span className="text-ink-faint">Event:</span> <span className="text-ink">{fromInquiry.eventType}</span>
              </p>
            ) : null}
            {fromInquiry.place ? (
              <p className="mt-1">
                <span className="text-ink-faint">Where:</span> <span className="text-ink">{fromInquiry.place}</span>{" "}
                <span>— add the venue&apos;s street address below.</span>
              </p>
            ) : null}
            {fromInquiry.note ? (
              <p className="mt-2 whitespace-pre-wrap border-l-2 border-line pl-3">{fromInquiry.note}</p>
            ) : null}
            {SPECIAL_REQUESTS_ENABLED && fromInquiry.note ? (
              addSpecialRequest(draft, fromInquiry.note) === null ? (
                <p className="mt-2 text-xs text-ink-faint">Added as a Special requests section. Edit or remove it below.</p>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const note = fromInquiry.note;
                    if (note) setDraft((d) => ({ ...d, ...addSpecialRequest(d, note) }));
                  }}
                  className="mt-2 text-sm font-semibold text-gold hover:underline"
                >
                  Add as a Special requests section
                </button>
              )
            ) : null}
          </div>
        ) : null}
        {mentioned && (!editing || editing.contract_status === "draft") ? (
          <MentionedInChat mentions={mentioned} patchFor={(m) => mentionPatch(m, draft, services)} onUse={set} />
        ) : null}
        {fromCalls ? (
          <FromTheCall
            data={fromCalls}
            patchFor={(f) => findingPatch(f, draft, services)}
            allAgreed={() => agreedPatch(fromCalls.findings, draft, services)}
            onUse={set}
          />
        ) : null}
        {noInquiryFrom && conversationId ? (
          <div role="status" className="mt-3 rounded-lg border border-gold/40 bg-panel px-3 py-3 text-sm text-ink-soft">
            <p>
              <span className="font-semibold text-ink">{noInquiryFrom} hasn&apos;t sent their event details yet.</span>{" "}
              A contract built from their inquiry form starts with the date, place and guests filled in.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="ghost"
                disabled={inquiryAsk.busy || inquiryAsk.sent}
                onClick={() => {
                  setInquiryAsk({ sent: false, error: null, busy: true });
                  requestInquiryForm(conversationId)
                    .then(() => {
                      countUse({ name: "inquiry_form_sent", props: { from: "editor" } });
                      setInquiryAsk({ sent: true, error: null, busy: false });
                    })
                    .catch((err) =>
                      setInquiryAsk({
                        sent: false,
                        error: err instanceof ApiError ? err.message : "Couldn't send the inquiry form.",
                        busy: false,
                      }),
                    );
                }}
              >
                {inquiryAsk.sent ? "Inquiry form sent" : "Send inquiry form"}
              </Button>
              {inquiryAsk.error ? <span className="text-sm text-red-700 dark:text-red-300">{inquiryAsk.error}</span> : null}
            </div>
          </div>
        ) : null}
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <article
          aria-label="Contract document"
          className="min-w-0 rounded-2xl border border-card-edge bg-card px-5 py-6 shadow-[var(--shadow-card)] sm:px-10 sm:py-10"
        >
          <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-gold">{businessName}</p>
          <input
            aria-label="Agreement title"
            value={shownTitle}
            placeholder={defaultTitle}
            onChange={(e) => {
              setTitleEdited(true);
              set({ title: e.target.value });
            }}
            maxLength={200}
            // .serif's tight 1.14 line height (unlayered, so it beats the
            // text-* sizes) is shorter than Avenir Next's descenders, and an
            // input clips to its line box — "g" and "y" lost their tails.
            style={{ lineHeight: 1.35 }}
            className="serif mt-2 w-full border-0 border-b border-transparent bg-transparent px-0 py-1 text-2xl sm:text-3xl text-ink outline-none placeholder:text-ink-faint focus:border-gold"
          />
          {isTemplate ? null : (
            <p className="mt-1 text-sm text-ink-faint">
              {describeWhen(draft.dateIso, draft.multiDay ? draft.dateEnd : null, draft.timeStart, draft.timeEnd)}
              {draft.location ? ` · ${draft.location}` : ""}
            </p>
          )}

          <div className="mt-6">
            {shownLayout.map((b, idx) => (
              <DocBlock
                key={b.id}
                block={b}
                name={b.type === "terms" ? draft.clauses.find((c) => c.key === b.id)?.title : undefined}
                locked={isTemplate ? null : lockedIn(b.type)}
                canMoveUp={canMove(draft, b.id, -1)}
                canMoveDown={canMove(draft, b.id, 1)}
                issues={issuesFor(b)}
                notes={notesFor(b)}
                showIssues={showAll || touched.has(b.id)}
                onLeave={() => setTouched((t) => (t.has(b.id) ? t : new Set(t).add(b.id)))}
                onMove={(delta) => set({ layout: moveBlock(draft, b.id, delta) })}
                onAddBelow={() => addSection(undefined, idx + 1)}
                onRemove={b.type === "terms" ? () => removeSection(b.id) : undefined}
              >
                {renderBlock(b)}
              </DocBlock>
            ))}
          </div>

          <div className="mt-2 border-t border-dashed border-line pt-4">
            <p className="text-xs text-ink-faint">Add a terms section</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {cancellation ? null : (
                <button type="button" onClick={addCancellation} className={smallButton}>
                  + Cancellation
                </button>
              )}
              {clauseIdeas(vendor).filter((idea) => !draft.clauses.some((c) => c.title === idea.title)).map((idea) => (
                <button key={idea.title} type="button" onClick={() => addSection(idea)} className={smallButton}>
                  + {idea.title}
                </button>
              ))}
              <button
                type="button"
                onClick={() => addSection()}
                className="rounded-full border border-dashed border-card-edge px-3 py-1 text-xs font-semibold text-ink-soft hover:text-ink"
              >
                + Blank section
              </button>
            </div>
          </div>
        </article>

        <aside aria-label={isTemplate ? "Save" : "Send"} className="grid gap-4 lg:sticky lg:top-6">
          <div className="rounded-2xl border border-card-edge bg-card p-5 shadow-[var(--shadow-card)]">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink-faint">Contract total</p>
            <p className="serif mt-1 text-3xl text-ink" data-testid="rail-total">
              {money(total)}
            </p>
            <p className={`mt-1 text-xs ${scheduled === total ? "text-ink-faint" : "text-maroon dark:text-gold"}`}>
              {draft.schedule.length
                ? `${draft.schedule.length} payment${draft.schedule.length === 1 ? "" : "s"} · ${money(scheduled)} scheduled`
                : "No payments scheduled yet"}
            </p>

            {issues.length ? (
              <p className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel px-3 py-2 text-xs text-ink-soft">
                <span>
                  {issues.length === 1 ? "1 thing" : `${issues.length} things`} to fix before {isTemplate ? "it's ready to send" : "sending"}
                </span>
                <button type="button" onClick={showProblems} className="font-semibold text-gold underline-offset-4 hover:underline">
                  Show me
                </button>
              </p>
            ) : null}

            {!isTemplate && overCapacity ? (
              <p role="status" className="mt-3 rounded-lg bg-gold/10 px-3 py-2 text-xs text-ink-soft">
                {overCapacity.guests.toLocaleString()} guests is more than {overCapacity.name} holds (up to{" "}
                {overCapacity.capacity.toLocaleString()}).
              </p>
            ) : null}

            {!isTemplate && noPaymentDetails ? (
              <p role="status" className="mt-3 rounded-lg bg-gold/10 px-3 py-2 text-xs text-ink-soft">
                Your client can&apos;t pay the deposit yet: add your Venmo or Zelle in{" "}
                <Link href="/settings" className="font-semibold text-gold underline-offset-4 hover:underline">
                  Settings
                </Link>
                . You can still send it.
              </p>
            ) : null}

            {error ? (
              <p role="alert" className="mt-3 rounded-lg bg-maroon/10 px-3 py-2 text-sm text-maroon dark:text-gold">
                {error}
              </p>
            ) : null}

            {heldClash ? (
              <div role="alert" className="mt-3 rounded-lg bg-gold/10 px-3 py-2.5 text-sm text-ink-soft">
                <p>{heldClash.message}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="md" disabled={busy !== null} onClick={() => submit(heldClash.mode, true)}>
                    Send anyway
                  </Button>
                  <Button size="md" variant="quiet" onClick={() => setHeldClash(null)}>
                    Pick another date
                  </Button>
                </div>
              </div>
            ) : null}

            {isTemplate ? (
              <div className="mt-4 grid gap-2">
                <Field
                  label="Template name"
                  value={templateName}
                  maxLength={120}
                  onChange={(e) => setTemplateName(e.target.value)}
                />
                <Button disabled={busy !== null} onClick={() => void writeTemplate(templateName)}>
                  {busy === "save" ? "Saving…" : "Save template"}
                </Button>
                {startedFrom?.serviceId && startedFrom.edited ? (
                  <Button variant="quiet" disabled={busy !== null} onClick={() => void resetToPackage()}>
                    Reset to package
                  </Button>
                ) : null}
                <Field
                  label="Hold the date for (days)"
                  type="number"
                  min={1}
                  max={60}
                  placeholder={String(vendor.contract_hold_days ?? 7)}
                  value={draft.holdDays}
                  onChange={(e) => set({ holdDays: e.target.value })}
                  hint="How long a contract from this template holds the date once it's sent."
                />
                {holdIssue ? <p className="-mt-1 text-xs text-maroon dark:text-gold">{holdIssue}</p> : null}
              </div>
            ) : editing && !draftEdit ? (
              <Button className="mt-4 w-full" disabled={busy !== null} onClick={() => submit("save")}>
                {busy === "save" ? "Saving…" : revising ? "Send new version" : "Save changes"}
              </Button>
            ) : (
              <div className="mt-4 grid gap-2">
                {canSend ? (
                  <>
                    <Button disabled={busy !== null} onClick={() => submit("send")}>
                      {busy === "send" ? "Sending…" : sendLabel}
                    </Button>
                    <p className="text-xs text-ink-faint">
                      It goes to your chat with them, and we email them to open it there.
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-ink-faint">
                    Contracts go out in your client&apos;s chat. Start one from their conversation in Messages, or from
                    their lead — or save this as a draft.
                  </p>
                )}
                {request ? null : (
                  <Button variant="quiet" disabled={busy !== null} onClick={() => submit("draft")}>
                    {busy === "draft" ? "Saving…" : serverDraft ? "Save and close" : "Save as draft"}
                  </Button>
                )}
                {autosaveOn ? <SaveStatus state={saveState} /> : null}
                <Field
                  label="Hold the date for (days)"
                  type="number"
                  min={1}
                  max={60}
                  placeholder={String(vendor.contract_hold_days ?? 7)}
                  value={draft.holdDays}
                  onChange={(e) => set({ holdDays: e.target.value })}
                  hint="Sending or copying the link holds your date for them. If they haven't signed by then, it opens up again."
                />
                {holdIssue ? <p className="-mt-1 text-xs text-maroon dark:text-gold">{holdIssue}</p> : null}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* On a phone the rail falls below a long document; keep the total and
          the one action that matters in reach. */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-card-edge bg-card/95 px-4 py-3 shadow-[0_-8px_24px_rgba(42,12,25,0.08)] backdrop-blur lg:hidden">
        <div className="min-w-0">
          <p className="text-[0.65rem] uppercase tracking-[0.12em] text-ink-faint">Total</p>
          <p className="serif text-lg text-ink">{money(total)}</p>
        </div>
        <Button disabled={busy !== null} onClick={primary.run}>
          {primary.label}
        </Button>
      </div>

      <ContractPreview
        open={previewing}
        onClose={() => setPreviewing(false)}
        draft={draft}
        title={draft.title || defaultTitle}
        vendorName={businessName}
        clientName={clientName}
      />
    </div>
  );
}
