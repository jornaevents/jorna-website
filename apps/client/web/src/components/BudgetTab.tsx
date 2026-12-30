"use client";

// An event's Budget tab (Jorna-Client design; client redesign PR 10): the
// budget against what's signed, paid and still to pay, then every payment on
// the signed contracts by month. Signed contracts only — one that's been sent
// and not signed is named underneath and counted once it is. A payment opens
// its vendor, where it's paid and marked sent.

import { centsMoney, paymentRows, shortDate } from "@/lib/contract";
import type { EventItem, EventVendor } from "@/lib/types";
import { Badge, type Tone } from "@/components/kit";

const STATE: Record<string, { text: string; tone: Tone }> = {
  received: { text: "Paid", tone: "green" },
  sent: { text: "Sent", tone: "gold" },
  overdue: { text: "Overdue", tone: "maroon" },
  due: { text: "Due today", tone: "gold" },
  upcoming: { text: "Upcoming", tone: "neutral" },
};

function monthName(key: string): string {
  if (!key) return "No date yet";
  const d = new Date(`${key}-01T00:00:00`);
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

export function BudgetTab({ event, rows, onOpen }: { event: EventItem; rows: EventVendor[]; onOpen: (rowId: string) => void }) {
  const signed = rows.reduce((sum, row) => sum + (row.signed_at ? row.price.amount_cents ?? 0 : 0), 0);
  const payments = rows.flatMap((row) => paymentRows(row).map((payment) => ({ ...payment, vendor: row })));
  const months = new Map<string, typeof payments>();
  payments.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  for (const payment of payments) {
    const month = payment.due?.slice(0, 7) ?? "";
    const group = months.get(month);
    if (group) group.push(payment);
    else months.set(month, [payment]);
  }
  const paid = payments.reduce((sum, payment) => sum + (payment.state === "received" ? payment.installment.amount_cents : 0), 0);
  const owed = payments.reduce((sum, payment) => sum + (payment.state === "received" || payment.state === "sent" ? 0 : payment.installment.amount_cents), 0);
  const pending = rows.filter((row) => row.stage === "negotiation" && ["sent", "viewed", "awaiting_vendor"].includes(row.contract_status ?? ""));
  const pendingCents = pending.reduce((sum, row) => sum + (row.price.amount_cents ?? 0), 0);
  const budgetCents = event.budget == null ? null : Math.round(event.budget * 100);
  // Vendors booked outside Jorna have no contract here, but their price is
  // still spent (backend DECISIONS #77).
  const outside = rows.filter((row) => row.source === "outside");
  const outsideCents = outside.reduce((sum, row) => sum + (row.price.amount_cents ?? 0), 0);
  const committed = signed + outsideCents;
  const over = budgetCents != null && committed > budgetCents;

  const figures: [string, string][] = [
    ["Event budget", budgetCents != null ? centsMoney(budgetCents) : "Not set"],
    ["Signed contracts", centsMoney(signed)],
    ...(outside.length ? [["Booked outside Jorna", centsMoney(outsideCents)] as [string, string]] : []),
    ["Paid", centsMoney(paid)],
    ["Still to pay", centsMoney(owed)],
  ];

  return (
    <>
      <p className="eyebrow">Budget</p>
      <h2 className="mt-2 font-serif text-xl font-bold tracking-[-0.02em] text-ink">Where the money stands</h2>
      <p className="mt-1 text-sm text-ink-soft">Payments go straight to each vendor. Jorna keeps track of them.</p>

      <dl className={`mt-5 grid grid-cols-2 gap-3 ${figures.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {figures.map(([label, value]) => (
          <div key={label} className="rounded-[14px] border border-line bg-card p-4">
            <dt className="text-[0.75rem] font-semibold text-ink-soft">{label}</dt>
            <dd className="font-serif text-[1.45rem] font-bold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {over ? (
        <p className="mt-3 text-sm text-maroon">
          {outside.length ? "Your vendors are" : "Signed contracts are"} {centsMoney(committed - budgetCents!)} over your budget.
        </p>
      ) : null}
      {pending.length > 0 ? (
        <p className="mt-3 text-sm text-ink-soft">
          Pending contracts: {centsMoney(pendingCents)} from {pending.map((row) => row.vendor_name ?? "Vendor").join(" and ")} — not counted until signed.
        </p>
      ) : null}

      <section aria-label="Payments" className="mt-6">
        <h3 className="font-serif text-base font-bold text-ink">Payments</h3>
        {months.size === 0 ? (
          <p className="mt-3 rounded-xl border border-line bg-card px-4 py-5 text-center text-sm text-ink-soft">
            No payments yet. They appear here once a contract is signed.
          </p>
        ) : (
          [...months].map(([month, list]) => (
            <div key={month || "undated"} className="mt-4">
              <p className="mb-2 text-[0.72rem] font-bold uppercase tracking-[0.1em] text-ink-faint">{monthName(month)}</p>
              <ul className="grid gap-2">
                {list.map((row) => (
                  <li key={`${row.vendor.id}-${row.installment.id}`}>
                    <button
                      type="button"
                      onClick={() => onOpen(row.vendor.id)}
                      className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-left text-sm hover:border-gold"
                    >
                      <span className="grid min-w-0">
                        <strong className="truncate text-ink">{row.vendor.vendor_name ?? "Vendor"}</strong>
                        <span className="text-xs text-ink-soft">
                          {row.installment.label}
                          {row.due ? ` · ${shortDate(row.due)}` : ""}
                        </span>
                      </span>
                      <strong className="text-ink">{centsMoney(row.installment.amount_cents)}</strong>
                      <Badge tone={STATE[row.state].tone}>{STATE[row.state].text}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </>
  );
}
