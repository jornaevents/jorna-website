"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiError } from "@jorna/shared/lib/api";
import { Button, LinkButton } from "@jorna/shared/components/ui";
import { useAuth } from "@/lib/auth";
import { getEventVendors, listBundles, listEvents } from "@/lib/jorna";
import { daysAway, prettyDate, toCelebrations } from "@/lib/myEvents";
import { centsMoney } from "@/lib/contract";
import { type BundleDetail, type EventItem, type EventVendors } from "@/lib/types";
import { MiniProgress } from "@/components/kit";
import { BudgetTab } from "@/components/BudgetTab";
import { DayOfTab } from "@/components/DayOfTab";
import { EditEventDrawer } from "@/components/EditEventDrawer";
import { EventOverview } from "@/components/EventOverview";
import { GuestListSection } from "@/components/GuestList";
import { InquirySheet } from "@/components/InquiryButton";
import { EventSkeleton } from "@/components/Skeletons";
import { VendorDrawer } from "@/components/VendorDrawer";
import { EVENT_ZOOM_NAME, eventArrived, zoomPending } from "@/lib/eventZoom";
import { signInUrl } from "@/lib/vendorSite";

const TABS = [
  ["overview", "Overview"], ["guests", "Guest List"], ["budget", "Budget"], ["dayof", "Day-of"],
] as const;

function eventFacts(event: EventItem) {
  const start = prettyDate(event.date_iso);
  const end = prettyDate(event.date_end);
  const days = daysAway(event.date_iso);
  const countdown = days == null || days < 0 ? null : days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"} to go`;
  return [
    start && end && start !== end ? `${start} – ${end}` : start,
    event.location, countdown,
  ].filter(Boolean).join(" · ");
}

function Workspace({ eventId, tab }: { eventId: string; tab: string }) {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [event, setEvent] = useState<EventItem | null | undefined>(undefined);
  const [eventError, setEventError] = useState<string | null>(null);
  const [vendors, setVendors] = useState<EventVendors | null>(null);
  const [vendorError, setVendorError] = useState<string | null>(null);
  const [dayOf, setDayOf] = useState<{ bundles: BundleDetail[]; error?: string } | null>(null);
  const [openVendor, setOpenVendor] = useState<string | null>(null);
  const [inquiring, setInquiring] = useState<{ id: string; name: string; serviceId: string | null; serviceName: string | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const requestId = useRef(0);
  const needsVendors = tab === "overview" || tab === "budget";

  const loadEvent = useCallback(() => {
    if (!user || !eventId) return;
    return listEvents().then(
      (events) => {
        setEvent(events.find((item) => item.event_id === eventId) ?? null);
        setEventError(null);
      },
      (err) => setEventError(err instanceof ApiError ? err.message : "Couldn't load this event."),
    );
  }, [user, eventId]);

  const loadVendors = useCallback(() => {
    if (!user || !eventId) return;
    const id = ++requestId.current;
    return getEventVendors(eventId).then(
      (next) => {
        if (id !== requestId.current) return;
        setVendors(next);
        setVendorError(null);
      },
      (err) => {
        if (id !== requestId.current) return;
        setVendorError(err instanceof ApiError ? err.message : "Couldn't load this event's vendors.");
      },
    );
  }, [user, eventId]);

  useEffect(() => {
    if (!authLoading && !user) {
      window.location.replace(signInUrl(`/event?id=${encodeURIComponent(eventId)}${tab === "overview" ? "" : `&tab=${tab}`}`));
    }
  }, [authLoading, user, eventId, tab]);

  useEffect(() => { void loadEvent(); }, [loadEvent]);
  useEffect(() => {
    if (needsVendors) void loadVendors();
  }, [needsVendors, loadVendors]);
  useEffect(() => {
    if (!user || tab !== "dayof") return;
    let current = true;
    listBundles().then(
      (bundles) => { if (current) setDayOf({ bundles }); },
      () => { if (current) setDayOf({ bundles: [], error: "Couldn't load the run sheet." }); },
    );
    return () => { current = false; };
  }, [user, tab]);

  const loadingEvent = authLoading || !user || (Boolean(eventId) && event === undefined && !eventError);
  const loadingVendors = Boolean(event && needsVendors && !vendors && !vendorError);
  useEffect(() => {
    if (!loadingEvent && !loadingVendors) eventArrived();
  }, [loadingEvent, loadingVendors]);

  if (loadingEvent || loadingVendors) return <EventSkeleton />;
  if (!event) {
    return (
      <div className="py-20 text-center">
        <p className="text-ink-soft">{eventError ?? "That event isn't here any more."}</p>
        <LinkButton href="/bundles" variant="ghost" className="mt-5">All events</LinkButton>
      </div>
    );
  }

  const open = vendors?.vendors.find((row) => row.id === openVendor);
  const budget = event.budget == null ? null : Math.round(event.budget * 100);
  const eventPath = `/event?id=${encodeURIComponent(event.event_id)}`;
  const isOverview = tab === "overview";
  const celebration = dayOf ? toCelebrations([event], dayOf.bundles)[0] : undefined;

  return (
    <div className="mx-auto w-[min(1112px,100%-2rem)] py-6 desk:py-10"
      style={zoomPending() ? { viewTransitionName: EVENT_ZOOM_NAME } : undefined}>
      <Link href="/bundles" className="text-sm font-semibold text-ink-soft hover:text-ink">← All Events</Link>
      <div className="mt-4 grid gap-4 desk:grid-cols-[200px_minmax(0,860px)] desk:gap-6">
        <header className="rounded-2xl border border-line bg-card p-4 sm:p-5 desk:col-start-2 desk:row-start-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-serif text-3xl font-bold tracking-[-0.04em] text-ink sm:text-4xl">{event.name}</h1>
              <p className="mt-1 text-sm text-ink-soft">{eventFacts(event) || "Date and place not set yet"}</p>
            </div>
            <Button variant="ghost" size="md" onClick={() => setEditing(true)}>Edit event</Button>
          </div>
          {isOverview && vendors ? (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 text-sm font-semibold text-ink">
                {vendors.booked_category_count} of {vendors.category_count} vendors booked
                {budget == null ? null : <> · {centsMoney(vendors.committed_cents)} of {centsMoney(budget)} budget</>}
              </p>
              <MiniProgress label="Vendors booked" value={vendors.booked_category_count} max={vendors.category_count} />
            </div>
          ) : null}
        </header>
        <aside aria-label="Event sections" className="desk:col-start-1 desk:row-span-2 desk:row-start-1">
          <nav aria-label="Event sections" className="flex flex-wrap gap-1 desk:grid">
            {TABS.map(([key, label]) => (
              <Link key={key} href={key === "overview" ? eventPath : `${eventPath}&tab=${key}`}
                aria-current={tab === key ? "page" : undefined}
                className={`rounded-xl px-3 py-2.5 text-sm font-semibold ${tab === key ? "bg-card text-ink" : "text-ink-soft hover:bg-card"}`}>
                {label}
              </Link>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 desk:col-start-2">
          {needsVendors && vendorError ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-4">
              <p role="alert" className="text-sm text-maroon dark:text-gold">{vendorError}</p>
              <Button size="md" variant="ghost" onClick={() => void loadVendors()}>Try again</Button>
            </div>
          ) : null}
          {isOverview && vendors ? (
            <EventOverview event={event} data={vendors} onOpen={(row) => setOpenVendor(row.id)}
              onEventUpdated={(updated) => { setEvent(updated); void loadVendors(); }} onVendorsChanged={loadVendors} />
          ) : null}
          {tab === "guests" ? <GuestListSection eventId={event.event_id} plannedFor={event.guest_count ?? null} /> : null}
          {tab === "budget" && vendors ? <BudgetTab event={event} rows={vendors.vendors} onOpen={setOpenVendor} /> : null}
          {tab === "dayof" ? (
            dayOf?.error ? <p role="alert" className="text-sm text-maroon dark:text-gold">{dayOf.error}</p>
              : celebration ? <DayOfTab celebration={celebration} /> : <p role="status" className="text-sm text-ink-soft">Loading the run sheet…</p>
          ) : null}
        </div>
      </div>

      {open && !inquiring ? <VendorDrawer key={open.id} row={open} eventId={event.event_id} onClose={() => setOpenVendor(null)} onChanged={loadVendors}
        onInquire={() => {
          if (!open.vendor_id) return;
          setOpenVendor(null);
          setInquiring({ id: open.vendor_id, name: open.vendor_name ?? "the vendor", serviceId: open.service_id, serviceName: open.service_name });
        }} /> : null}
      {inquiring ? (
        <InquirySheet vendorId={inquiring.id} vendorName={inquiring.name} eventId={event.event_id}
          prefill={{ date: event.date_iso, eventType: event.event_type || event.name, city: event.location,
            guests: event.guest_count, serviceId: inquiring.serviceId, packageName: inquiring.serviceName }}
          onSent={() => void loadVendors()} onClose={() => setInquiring(null)} />
      ) : null}
      {editing ? (
        <EditEventDrawer event={event} onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); void loadEvent(); if (needsVendors) void loadVendors(); }}
          onDeleted={() => router.replace("/bundles")} />
      ) : null}
    </div>
  );
}

function EventRoute() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const tab = TABS.find(([key]) => key === params.get("tab"))?.[0] ?? "overview";
  return <Workspace key={id} eventId={id} tab={tab} />;
}

export default function EventPage() {
  return <Suspense fallback={<EventSkeleton />}><EventRoute /></Suspense>;
}
