"use client";

// The typical price of each service in each metro (backend DECISIONS #77).
// A directory package with no published price shows this range; with none
// set it shows "Price on request". Beside each row: the prices the research
// found on vendors' own sites, to set the range from.

import { useEffect, useMemo, useState } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { Button } from "@jorna/shared/components/ui";
import { useTaxonomy } from "@jorna/shared/lib/taxonomy";
import {
  listPublishedPrices,
  listTypicalPrices,
  setTypicalPrice,
  type PublishedPrices,
  type TypicalPrice,
} from "@/lib/jorna";
import { METROS } from "./flags";

const UNITS = ["event", "person", "hour", "day", "performer"];
const money = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

interface Draft {
  low: string;
  high: string;
  unit: string;
  note: string;
}

function Row({
  metro,
  serviceKey,
  label,
  current,
  published,
  onSaved,
}: {
  metro: string;
  serviceKey: string;
  label: string;
  current: TypicalPrice | undefined;
  published: PublishedPrices | undefined;
  onSaved: (message: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    low: current ? String(current.low) : "",
    high: current ? String(current.high) : "",
    unit: current?.price_unit ?? "event",
    note: current?.note ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const clear = !draft.low.trim() && !draft.high.trim();
    try {
      const out = await setTypicalPrice({
        metro,
        service_key: serviceKey,
        low: clear ? null : Number(draft.low),
        high: clear ? null : Number(draft.high),
        price_unit: draft.unit,
        note: draft.note.trim() || null,
      });
      onSaved(
        `${label}: ${clear ? "cleared" : "saved"}, ${out.packages_repriced} package${out.packages_repriced === 1 ? "" : "s"} repriced.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save that range.");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-24 rounded-lg border border-card-edge bg-card px-2 py-1.5 text-sm";
  return (
    <tr className="border-t border-card-edge align-top">
      <td className="py-2 pr-3 text-sm font-semibold text-ink">{label}</td>
      <td className="py-2 pr-2">
        <input aria-label={`${label} low`} inputMode="decimal" className={input} value={draft.low}
          onChange={(e) => setDraft({ ...draft, low: e.target.value })} placeholder="Low" />
      </td>
      <td className="py-2 pr-2">
        <input aria-label={`${label} high`} inputMode="decimal" className={input} value={draft.high}
          onChange={(e) => setDraft({ ...draft, high: e.target.value })} placeholder="High" />
      </td>
      <td className="py-2 pr-2">
        <select aria-label={`${label} unit`} className={input} value={draft.unit}
          onChange={(e) => setDraft({ ...draft, unit: e.target.value })}>
          {UNITS.map((u) => (
            <option key={u} value={u}>per {u}</option>
          ))}
        </select>
      </td>
      <td className="py-2 pr-2">
        <input aria-label={`${label} note`} className="w-48 rounded-lg border border-card-edge bg-card px-2 py-1.5 text-sm"
          value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="Where it's from" />
      </td>
      <td className="py-2 pr-2 text-xs text-ink-faint">
        {published?.prices.length
          ? published.prices.map((p, i) => (
              <span key={i} className="mr-2 inline-block">
                {money(p.price)}{p.price_unit ? `/${p.price_unit}` : ""} ({p.business_name})
              </span>
            ))
          : "None published"}
      </td>
      <td className="py-2">
        <Button variant="ghost" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </Button>
        {error ? <p className="mt-1 text-xs text-maroon">{error}</p> : null}
      </td>
    </tr>
  );
}

export function TypicalPrices({ serviceKeys }: { serviceKeys: string[] }) {
  const taxonomy = useTaxonomy();
  const [metro, setMetro] = useState(METROS[0].key);
  const [loaded, setLoaded] = useState<{ ranges: TypicalPrice[]; published: PublishedPrices[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listTypicalPrices(), listPublishedPrices()])
      .then(([ranges, published]) => !cancelled && setLoaded({ ranges, published }))
      .catch((err) => !cancelled && setError(err instanceof ApiError ? err.message : "Couldn't load the ranges."));
    return () => {
      cancelled = true;
    };
  }, [version]);

  const labels = useMemo(() => {
    const out: Record<string, string> = {};
    taxonomy?.groups.forEach((g) => g.services.forEach((s) => (out[s.key] = s.label)));
    return out;
  }, [taxonomy]);

  // The services the listings sell, plus any with a range already.
  const keys = useMemo(() => {
    const set = new Set(serviceKeys);
    loaded?.ranges.filter((r) => r.metro === metro).forEach((r) => set.add(r.service_key));
    loaded?.published.filter((p) => p.metro === metro && p.service_key).forEach((p) => set.add(p.service_key!));
    return [...set].sort((a, b) => (labels[a] ?? a).localeCompare(labels[b] ?? b));
  }, [serviceKeys, loaded, metro, labels]);

  return (
    <section className="rounded-2xl border border-card-edge bg-card p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="serif text-lg text-ink">Typical prices</h2>
          <p className="text-sm text-ink-faint">
            Shown on packages without a published price. Leave low and high empty for &ldquo;Price on request&rdquo;.
          </p>
        </div>
        <select aria-label="Metro" className="rounded-lg border border-card-edge bg-card px-3 py-2 text-sm"
          value={metro} onChange={(e) => setMetro(e.target.value)}>
          {METROS.map((m) => (
            <option key={m.key} value={m.key}>{m.label}</option>
          ))}
        </select>
      </div>
      {notice ? <p className="mt-3 text-sm text-ink-soft">{notice}</p> : null}
      {error ? <p className="mt-3 text-sm text-maroon">{error}</p> : null}
      {loaded ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-ink-faint">
                <th className="pb-2">Service</th>
                <th className="pb-2">Low</th>
                <th className="pb-2">High</th>
                <th className="pb-2">Unit</th>
                <th className="pb-2">Note</th>
                <th className="pb-2">Published by vendors</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => {
                const current = loaded.ranges.find((r) => r.metro === metro && r.service_key === key);
                return (
                  <Row
                    // A row starts over only once its own saved range has loaded.
                    // Until then it keeps what was typed: a blank row's Save
                    // would clear the range.
                    key={`${metro}:${key}:${current?.updated_at ?? "none"}`}
                    metro={metro}
                    serviceKey={key}
                    label={labels[key] ?? key}
                    current={current}
                    published={loaded.published.find((p) => p.metro === metro && p.service_key === key)}
                    onSaved={(m) => {
                      setNotice(m);
                      setVersion((v) => v + 1);
                    }}
                  />
                );
              })}
            </tbody>
          </table>
          {keys.length === 0 ? <p className="text-sm text-ink-faint">No listings in this metro yet.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
