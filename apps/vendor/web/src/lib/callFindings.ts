// "From the call" beside the contract (voice calls step 6, backend DECISIONS
// #64): what a chat's calls said about the contract, found by a model and
// checked by the backend, each with the few transcript lines it rests on.
// Use puts a value on the contract (a request goes on its Special requests
// section); nothing changes until the vendor taps it.
//
// Pure, so each rule can be tested. Findings of a kind Mentioned in chat
// already knows (date, times, guests, hours, add-on, price, discount) go
// through its rules (lib/mentionUse), so the two panels can't disagree about
// what Use does; the rest have their own here.

import {
  draftQuantities,
  packageLines,
  presetSchedule,
  totalCents,
  type Draft,
} from "@jorna/shared/lib/contractDraft";
import type { Mention } from "./chatMentions";
import { mentionPatch } from "./mentionUse";
import { addSpecialRequest } from "./specialRequests";
import type { ServiceItem } from "./types";

export type FindingField =
  | "date" | "end_date" | "times" | "location" | "guests" | "package" | "addon" | "hours"
  | "price" | "discount" | "deposit" | "cancellation_days" | "overtime_rate" | "special_request";

export type FindingStatus = "agreed" | "proposed_by_client" | "proposed_by_vendor" | "turned_down" | "unresolved";

export interface CallFinding {
  finding_id: string;
  field: FindingField;
  value: string;
  ref_id: string | null;
  status: FindingStatus;
  said_by: "vendor" | "client" | "both";
  lines: { speaker: "vendor" | "client"; at: string; text: string }[];
}

export interface CallFindings {
  findings: CallFinding[];
  open_questions: string[];
  /** A call is still being transcribed or read. */
  pending: boolean;
}

export const FIELD_LABEL: Record<FindingField, string> = {
  date: "Date",
  end_date: "Last day",
  times: "Time",
  location: "Where",
  guests: "Guests",
  package: "Package",
  addon: "Add-on",
  hours: "Hours",
  price: "Price",
  discount: "Discount",
  deposit: "Deposit",
  cancellation_days: "Cancellation",
  overtime_rate: "Overtime",
  special_request: "Request",
};

export const STATUS_TEXT: Record<FindingStatus, string> = {
  agreed: "Agreed",
  proposed_by_client: "Client asked",
  proposed_by_vendor: "You offered",
  turned_down: "Turned down",
  unresolved: "Not settled",
};

function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`;
}

function day(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function dollars(text: string): string {
  const n = Number(text);
  return Number.isFinite(n) ? `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : text;
}

/** How a finding reads: "Sat, May 22, 2027", "4:00 PM – 10:00 PM", "$5,000 per event". */
export function findingLabel(f: CallFinding): string {
  switch (f.field) {
    case "date":
    case "end_date":
      return day(f.value);
    case "times": {
      const [start, end] = f.value.split("-");
      return start && end ? `${clock(start)} – ${clock(end)}` : f.value;
    }
    case "guests":
      return `${f.value} guests`;
    case "hours":
      return `${f.value} ${f.value === "1" ? "hour" : "hours"}`;
    case "price": {
      const [amount, unit] = f.value.split("/");
      return unit && unit !== "event" ? `${dollars(amount)} per ${unit}` : `${dollars(amount)} per event`;
    }
    case "discount":
      return `${dollars(f.value)} off`;
    case "deposit":
      return `${f.value}% deposit`;
    case "cancellation_days":
      return `Cancel up to ${f.value} ${f.value === "1" ? "day" : "days"} before`;
    case "overtime_rate":
      return `${dollars(f.value)} an hour past the included time`;
    default:
      return f.value;
  }
}

const AS_MENTION: Partial<Record<FindingField, Mention["kind"]>> = {
  date: "date",
  times: "times",
  guests: "guests",
  hours: "hours",
  addon: "addon",
  price: "price",
  discount: "discount",
};

/** What Use changes on the contract as it stands, or null (nothing to
 *  change, or a turned-down value). A request goes on the contract's Special
 *  requests section, in the model's short wording, for the vendor to edit. */
export function findingPatch(f: CallFinding, draft: Draft, services: ServiceItem[]): Partial<Draft> | null {
  if (f.status === "turned_down") return null;
  const kind = AS_MENTION[f.field];
  if (kind) {
    const mention: Mention = {
      id: f.finding_id,
      kind,
      // An add-on mention carries its id; every other kind the value.
      value: kind === "addon" ? (f.ref_id ?? "") : f.value,
      label: findingLabel(f),
      quote: "",
      messageId: "",
      sender: "",
      at: "",
      usable: true,
      ...(kind === "price" && f.ref_id ? { serviceId: f.ref_id } : {}),
    };
    return mentionPatch(mention, draft, services);
  }
  switch (f.field) {
    case "end_date":
      return draft.multiDay && draft.dateEnd === f.value ? null : { multiDay: true, dateEnd: f.value };
    case "location":
      return draft.location === f.value ? null : { location: f.value };
    case "package": {
      const service = services.find((s) => s.service_id === f.ref_id);
      if (!service) return null;
      const current = draft.lines.find((l) => l.kind === "package");
      if (current?.serviceId === service.service_id) return null;
      // Priced for the contract's own hours, guests and days, as Add package
      // does: a per-hour package isn't one hour, or a blank $0 line.
      const [line, ...extra] = packageLines(service, draftQuantities(draft));
      return {
        lines: current
          ? draft.lines.flatMap((l) => (l.key === current.key ? [{ ...line, key: current.key }, ...extra] : [l]))
          : [line, ...extra, ...draft.lines],
      };
    }
    case "deposit": {
      const percent = Number(f.value);
      if (!(percent > 0 && percent <= 100)) return null;
      // Deposit now, the balance when the current schedule has it due.
      const balance = draft.schedule.find((p) => p.dueType === "before_event")?.dueDays;
      return { schedule: presetSchedule("deposit_balance", totalCents(draft), percent, Number(balance) || 14) };
    }
    case "cancellation_days":
      return draft.cancellationDays === f.value ? null : { cancellationDays: f.value };
    case "overtime_rate":
      return draft.overtimeRate === f.value ? null : { overtimeRate: f.value };
    case "special_request":
      return addSpecialRequest(draft, f.value);
    default:
      return null;
  }
}

/** Use all: every agreed finding, each applied to the contract as the ones
 *  before it left it. Null when none would change anything. */
export function agreedPatch(
  findings: CallFinding[],
  draft: Draft,
  services: ServiceItem[],
): { patch: Partial<Draft>; used: CallFinding[] } | null {
  let next = draft;
  const patch: Partial<Draft> = {};
  const used: CallFinding[] = [];
  for (const f of findings) {
    if (f.status !== "agreed") continue;
    const p = findingPatch(f, next, services);
    if (!p) continue;
    next = { ...next, ...p };
    Object.assign(patch, p);
    used.push(f);
  }
  return used.length ? { patch, used } : null;
}
