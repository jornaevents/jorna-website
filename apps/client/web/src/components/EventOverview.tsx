"use client";

import { useId, useState } from "react";
import { Button, LinkButton } from "@jorna/shared/components/ui";
import { useTaxonomy } from "@jorna/shared/lib/taxonomy";
import { ApiError } from "@jorna/shared/lib/api";
import { Badge } from "@/components/kit";
import { Drawer } from "@/components/Drawer";
import { OutsideBookingForm } from "@/components/OutsideBookingForm";
import { EVENT_STAGES, eventVendorAction, eventVendorActions, eventVendorCategory, eventVendorPrice } from "@/lib/eventVendors";
import { updateEvent } from "@/lib/jorna";
import { CATEGORY_LABELS, type EventItem, type EventVendor, type EventVendorStage, type EventVendors } from "@/lib/types";

const panel = "rounded-2xl border border-line bg-card p-4 sm:p-5";
const heading = "font-serif text-xl font-bold tracking-[-0.02em] text-ink";
const categoryOrder = ["venue", "catering", "photography", "decor", "floral_decor", "dj", "mehndi_artist", "mehndi", "bridal_makeup", "makeup"];

function categoryRank(key: string) {
  const rank = categoryOrder.indexOf(key);
  return rank === -1 ? categoryOrder.length : rank;
}

function AddCategory({ event, vendors, onClose, onSaved }: {
  event: EventItem;
  vendors: EventVendor[];
  onClose: () => void;
  onSaved: (event: EventItem) => void;
}) {
  const id = useId();
  const taxonomy = useTaxonomy();
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const covered = new Set([...(event.services_needed ?? []), ...vendors.map((vendor) => vendor.category)]);
  const options = taxonomy
    ? taxonomy.groups.flatMap((group) => group.services)
    : Object.entries(CATEGORY_LABELS).map(([key, label]) => ({ key, label }));
  const available = options.filter((option) => !covered.has(option.key));

  async function save() {
    if (!category || covered.has(category) || busy) return;
    setBusy(true);
    setError("");
    try {
      onSaved(await updateEvent(event.event_id, { services_needed: [...(event.services_needed ?? []), category] }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't add the category. Try again.");
      setBusy(false);
    }
  }

  return (
    <Drawer label="Add a category" onClose={onClose}>
      <h2 className={heading}>Add a category</h2>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-4 grid gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-ink">Category</label>
        <select id={id} className="rounded-xl border border-line bg-ground-2 p-3 text-ink" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Choose a category</option>
          {available.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
        </select>
        {error ? <p role="alert" className="text-sm text-maroon dark:text-gold">{error}</p> : null}
        <Button type="submit" disabled={!category || busy}>{busy ? "Adding…" : "Add category"}</Button>
      </form>
    </Drawer>
  );
}

export function EventOverview({ event, data, onOpen, onEventUpdated, onVendorsChanged }: {
  event: EventItem;
  data: EventVendors;
  onOpen: (vendor: EventVendor) => void;
  onEventUpdated: (event: EventItem) => void;
  /** After a vendor booked elsewhere is added. */
  onVendorsChanged: () => void | Promise<void>;
}) {
  const [filter, setFilter] = useState<EventVendorStage | "all">("all");
  const [adding, setAdding] = useState(false);
  const [elsewhere, setElsewhere] = useState<string | null>(null);
  const { vendors, open_categories: openCategories } = data;
  const actions = eventVendorActions(vendors);
  const filtered = vendors.filter((vendor) => filter === "all" || vendor.stage === filter)
    .sort((a, b) => categoryRank(a.category) - categoryRank(b.category));
  const filters = [{ key: "all" as const, label: "All" }, ...EVENT_STAGES];
  const taxonomy = useTaxonomy();
  const serviceKeys = new Set(taxonomy?.groups.flatMap((group) => [group.key, ...group.services.map((service) => service.key)]));
  return (
    <div className="grid gap-4">
      <section aria-label="Your turn" className={panel}>
        <h2 className={heading}>Your turn</h2>
        {actions.length ? (
          <ul className="mt-3 divide-y divide-line">
            {actions.map(({ vendor, action }) => {
              const { label, title, detail } = eventVendorAction(vendor, action);
              return (
                <li key={vendor.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{title}</p>
                    {detail ? <p className="mt-0.5 text-xs text-ink-soft">{detail}</p> : null}
                  </div>
                  <Button type="button" size="md" variant="ghost" className="shrink-0" onClick={() => onOpen(vendor)}>{label}</Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">Nothing needs you. We&apos;ll tell you when a vendor replies.</p>
        )}
      </section>

      <section aria-label="Your vendors" className={panel}>
        <h2 className={heading}>Your vendors</h2>
        <div role="group" aria-label="Filter vendors" className="mt-3 flex flex-wrap gap-2">
          {filters.map(({ key, label }) => {
            const count = key === "all" ? vendors.length : vendors.filter((vendor) => vendor.stage === key).length;
            return (
              <button key={key} type="button" aria-pressed={key === filter} onClick={() => setFilter(key)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${key === filter ? "border-maroon bg-maroon text-white" : "border-line text-ink-soft hover:bg-panel"}`}>
                {label} <span className="tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
        {filtered.length ? (
          <ul className="mt-3 divide-y divide-line">
            {filtered.map((vendor) => {
              const stage = EVENT_STAGES.find(({ key }) => key === vendor.stage)!;
              return (
                <li key={vendor.id}>
                  <button type="button" onClick={() => onOpen(vendor)}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 rounded-lg py-3 text-left hover:bg-panel sm:grid-cols-[minmax(90px,0.65fr)_minmax(0,1.65fr)_auto_auto_auto] sm:gap-x-3">
                    <span className="text-xs font-semibold text-ink-soft max-sm:col-span-3">{eventVendorCategory(vendor.category)}</span>
                    <span className="grid min-w-0">
                      <strong className="truncate text-sm text-ink">{vendor.vendor_name ?? "Vendor"}</strong>
                      {vendor.service_name ? <span className="truncate text-xs text-ink-soft">{vendor.service_name}</span> : null}
                    </span>
                    <Badge tone={stage.tone}>{vendor.label || stage.label}</Badge>
                    <span className="text-right text-xs font-semibold tabular-nums text-ink sm:text-sm">{eventVendorPrice(vendor)}</span>
                    <span aria-hidden="true" className="hidden text-ink-soft sm:block">›</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="mt-3 rounded-xl bg-panel px-4 py-4 text-sm text-ink-soft">{vendors.length ? "No vendors in this stage." : "No vendors added yet."}</p>}
      </section>

      <section aria-label="Still to find" className={panel}>
        <h2 className={heading}>Still to find</h2>
        {openCategories.length ? (
          <>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-panel px-4 py-3">
              <p className="text-sm font-semibold text-ink">{openCategories.length} {openCategories.length === 1 ? "category needs" : "categories need"} a vendor</p>
              <LinkButton size="md" href={`/suggest?event=${encodeURIComponent(event.event_id)}`}>Suggest vendors</LinkButton>
            </div>
            <ul className="mt-3 divide-y divide-line">
              {openCategories.map((category) => (
                <li key={category} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-semibold text-ink">{eventVendorCategory(category)}</p>
                    <p className="text-xs text-ink-soft">No vendor yet</p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" size="md" variant="quiet" onClick={() => setElsewhere(category)}>Booked elsewhere</Button>
                    <LinkButton size="md" variant="ghost" href={`/marketplace?${serviceKeys.has(category) ? "service" : "category"}=${encodeURIComponent(category)}&event=${encodeURIComponent(event.event_id)}`}>Find a vendor</LinkButton>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">{data.category_count ? "Every category has a vendor ✓" : "Add the categories your event needs."}</p>
        )}
        <Button size="md" variant="quiet" className="mt-3" onClick={() => setAdding(true)}>+ Add a category</Button>
      </section>
      {adding ? <AddCategory event={event} vendors={vendors} onClose={() => setAdding(false)} onSaved={(updated) => {
        setAdding(false);
        onEventUpdated(updated);
      }} /> : null}
      {elsewhere ? (
        <Drawer label="Add a vendor you booked elsewhere" onClose={() => setElsewhere(null)}>
          <p className="eyebrow">{eventVendorCategory(elsewhere)}</p>
          <h2 className={`${heading} mt-2`}>Add a vendor you booked elsewhere</h2>
          <p className="mt-1 text-sm text-ink-soft">It shows as booked here and counts toward your budget.</p>
          <div className="mt-4">
            <OutsideBookingForm eventId={event.event_id} category={elsewhere} onCancel={() => setElsewhere(null)}
              onSaved={async () => { setElsewhere(null); await onVendorsChanged(); }} />
          </div>
        </Drawer>
      ) : null}
    </div>
  );
}
