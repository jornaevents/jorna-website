"use client";

// Suggest vendors v2 (backend DECISIONS #73), behind SUGGESTIONS_ENABLED: one
// plan for one function. The details the engine measures from (guests and
// where it is), the budget, the traditions and up to three hearted photos,
// then one pick per open slot with a few alternatives to swap in. "Add" puts a
// pick on the event as a draft (Ready to send) and "Undo" takes it off again;
// nothing reaches a vendor until it's sent from the event page.
//
// What the client answers is saved where it belongs — guests and address on
// the function, traditions and photos on the event — so the next run starts
// from it.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError } from "@jorna/shared/lib/api";
import { fromStreetAddress, isCompleteAddress, parseAddress, toStreetAddress, type Address } from "@jorna/shared/lib/address";
import { toggleWord, useTaxonomy } from "@jorna/shared/lib/taxonomy";
import { AddressFields } from "@jorna/shared/components/AddressFields";
import { WordPicker } from "@jorna/shared/components/WordPicker";
import { Button, LinkButton } from "@jorna/shared/components/ui";
import { acceptSuggestions, addFunction, getGuestList, getVibeBoard, suggestVendors, updateEvent, updateFunction } from "@/lib/jorna";
import { priceNote } from "@/lib/listing";
import { choices, dollarsFromCents, shownPackage, shownTotal, type Swaps } from "@/lib/suggestions";
import { categoryLabel, type EventFunction, type EventItem, type SuggestedPackage, type SuggestedSlot, type SuggestionPlan, type VibeBoardImage } from "@/lib/types";
import { Badge } from "@/components/kit";
import { FormSkeleton } from "@/components/Skeletons";
import { MIN_LOADING_MS, SuggestLoading } from "@/components/SuggestLoading";

type Step = "details" | "budget" | "traditions" | "photos";
const MAX_PHOTOS = 3;
// Slots whose packages are often priced per performer (a dhol player, a
// dancer): without a count the engine can't price them and shows "on request".
const PERFORMER_SLOTS = new Set(["dhol", "cultural_services"]);

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : "Something went wrong. Try again.");

export function SuggestFlow({ event, open, back }: { event: EventItem; open: string[]; back: string }) {
  const router = useRouter();
  const taxonomy = useTaxonomy();
  // The event's functions and the vibe board, loaded once. A board that fails
  // to load is treated as empty: it's an optional step.
  const [loaded, setLoaded] = useState<{ functions: EventFunction[]; board: VibeBoardImage[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([getGuestList(event.event_id), getVibeBoard().catch(() => ({ images: [] }))]).then(
      ([list, board]) => setLoaded({ functions: list.functions, board: board.images }),
      (err) => setLoadError(errorText(err)),
    );
  }, [event.event_id]);

  const [functionId, setFunctionId] = useState<string | null>(null);
  // Edited values; null means "still what was loaded", read through below.
  const [guests, setGuests] = useState<string | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [budget, setBudget] = useState<string | null>(null);
  const [performers, setPerformers] = useState("");
  const [traditions, setTraditions] = useState<string[]>(event.traditions ?? []);
  const [photos, setPhotos] = useState<string[]>(event.vibe_picks ?? []);

  const [step, setStep] = useState<Step>("details");
  const [stage, setStage] = useState<"form" | "loading" | "results">("form");
  const [showGaps, setShowGaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which run is current: going back while one loads drops its answer.
  const run = useRef(0);
  const [plan, setPlan] = useState<SuggestionPlan | null>(null);
  const [swaps, setSwaps] = useState<Swaps>({});
  // Slot → the draft booking its shown package became.
  const [added, setAdded] = useState<Record<string, string>>({});

  if (loadError) {
    return (
      <div className="py-20 text-center">
        <p role="alert" className="text-ink-soft">{loadError}</p>
        <LinkButton href={back} variant="ghost" className="mt-5">
          Back to {event.name}
        </LinkButton>
      </div>
    );
  }
  if (!loaded) return <FormSkeleton label="Loading your event…" fields={3} />;

  const fn = loaded.functions.find((f) => f.function_id === functionId) ?? loaded.functions[0] ?? null;
  const guestText = guests ?? String(fn?.guest_count ?? event.guest_count ?? "");
  const addressValue = address ?? (fn?.address ? fromStreetAddress(fn.address) : parseAddress(fn?.location ?? ""));
  const budgetText = budget ?? (event.budget != null ? String(event.budget) : "");
  // The engine measures from the function's address, else the event's venue,
  // so an event with a venue booked can skip it.
  const needsAddress = event.venue_latitude == null;
  const askPerformers = open.some((slot) => PERFORMER_SLOTS.has(slot));
  // Optional: blank sends nothing.
  const performerCount = askPerformers && performers.trim() ? Number(performers) : undefined;
  // Saved picks can outlive their photo or tradition (taken off the board or
  // the list); the backend refuses those, so only what's on screen is kept.
  const picks = photos.filter((id) => loaded.board.some((img) => img.image_id === id));
  const chosenTraditions = traditions.filter((key) => taxonomy?.traditions?.some((t) => t.key === key));
  const askTraditions = (taxonomy?.traditions?.length ?? 0) > 0;
  // Asked whenever there are photos: the engine already weighs the look less
  // for slots where it matters less (catering), and open slots are the old
  // slot keys, which the taxonomy here can't place in a group.
  const askPhotos = loaded.board.length > 0;
  const steps: Step[] = ["details", "budget", ...(askTraditions ? ["traditions" as const] : []), ...(askPhotos ? ["photos" as const] : [])];
  const at = steps.indexOf(step);

  function pickFunction(id: string) {
    setFunctionId(id);
    setGuests(null);
    setAddress(null);
  }

  async function saveDetails(): Promise<string | null> {
    const count = Number(guestText);
    const street = toStreetAddress(addressValue);
    const started = Object.values(addressValue).some((v) => v.trim());
    if (performerCount !== undefined && !(Number.isInteger(performerCount) && performerCount >= 1 && performerCount <= 500)) {
      setError("Performers should be a whole number, or leave it blank.");
      return null;
    }
    if (!(count >= 1) || (needsAddress && !street) || (started && !isCompleteAddress(addressValue))) {
      setShowGaps(true);
      setError(
        !(count >= 1)
          ? "Add how many guests are coming."
          : "Add the street address, so we can find vendors who travel there.",
      );
      return null;
    }
    const changes = { guest_count: count, ...(street ? { address: street } : {}) };
    const saved = fn
      ? await updateFunction(fn.function_id, changes)
      : await addFunction(event.event_id, { name: event.name, date_iso: event.date_iso || null, ...changes });
    setLoaded({ ...loaded!, functions: fn ? loaded!.functions.map((f) => (f.function_id === saved.function_id ? saved : f)) : [saved] });
    setFunctionId(saved.function_id);
    setGuests(null);
    setAddress(null);
    return saved.function_id;
  }

  async function next() {
    setError(null);
    setBusy(true);
    try {
      if (step === "details" && !(await saveDetails())) return;
      if (step === "budget" && !(Number(budgetText) > 0)) {
        setError("Add a budget for these vendors.");
        return;
      }
      if (step === "traditions") await updateEvent(event.event_id, { traditions: chosenTraditions });
      if (step === "photos") await updateEvent(event.event_id, { vibe_picks: picks });
      if (at < steps.length - 1) setStep(steps[at + 1]);
      else await suggest();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function suggest() {
    if (!fn) return;
    const id = ++run.current;
    setStage("loading");
    const minimum = new Promise((resolve) => window.setTimeout(resolve, MIN_LOADING_MS));
    try {
      const [res] = await Promise.all([
        suggestVendors(event.event_id, { function_id: fn.function_id, budget: Number(budgetText), slots: open, performer_count: performerCount }),
        minimum,
      ]);
      if (run.current !== id) return;
      setPlan(res);
      setSwaps({});
      setAdded({});
      setStage("results");
    } catch (err) {
      if (run.current !== id) return;
      setError(errorText(err));
      setStage("form");
    }
  }

  async function add(slots: string[]) {
    if (!plan || !fn) return;
    const bySlot = new Map(slots.map((s) => [s, shownPackage(plan.slots.find((x) => x.slot === s)!, swaps)?.service_id]));
    const ids = [...bySlot.values()].filter((v): v is string => !!v);
    if (!ids.length) return;
    setBusy(true);
    setError(null);
    try {
      const res = await acceptSuggestions(event.event_id, { function_id: fn.function_id, run_id: plan.run_id, add: ids, performer_count: performerCount });
      const next = { ...added };
      for (const [slot, serviceId] of bySlot) {
        const booking = res.added.find((a) => a.service_id === serviceId);
        if (booking) next[slot] = booking.booking_id;
      }
      setAdded(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function undo(slot: string) {
    if (!plan || !fn || !added[slot]) return;
    setBusy(true);
    setError(null);
    try {
      await acceptSuggestions(event.event_id, { function_id: fn.function_id, run_id: plan.run_id, remove: [added[slot]] });
      const next = { ...added };
      delete next[slot];
      setAdded(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const errorBox = error ? (
    <p role="alert" className="mt-4 rounded-lg bg-maroon/10 px-3 py-2 text-sm text-maroon">
      {error}
    </p>
  ) : null;

  if (stage === "loading") {
    return (
      <SuggestLoading
        backLabel={event.name}
        onBack={() => {
          run.current++;
          setStage("form");
        }}
        lines={[
          `Checking vendors who travel to ${fn?.name ?? event.name}`,
          `Balancing ${open.length} ${open.length === 1 ? "category" : "categories"} within ${dollarsFromCents(Number(budgetText) * 100)}`,
          picks.length || chosenTraditions.length ? "Matching your style and traditions" : "Matching your style",
        ]}
      />
    );
  }

  if (stage === "results" && plan) {
    const { totalCents, unpriced } = shownTotal(plan.slots, swaps);
    const over = totalCents - plan.budget_cents;
    // A package already on the event isn't added again: accept would book it twice.
    const canAdd = (s: SuggestedSlot) => { const p = shownPackage(s, swaps); return !!p && !p.on_event && !added[s.slot]; };
    const addable = plan.slots.filter(canAdd).map((s) => s.slot);
    const addedCount = Object.keys(added).length;
    return (
      <div className="mx-auto w-[min(860px,100%-2rem)] py-6 pb-28 desk:py-10">
        <button type="button" onClick={() => setStage("form")} className="text-sm font-semibold text-ink-soft hover:text-ink">
          ← Change answers
        </button>
        <p className="eyebrow mt-4">Suggest vendors</p>
        <h1 className="mt-3 font-serif text-[2rem] font-bold leading-[1.08] tracking-[-0.04em] text-ink">
          Your vendors for {fn?.name ?? event.name}
        </h1>

        <div className={`mt-4 rounded-2xl border p-4 ${over > 0 ? "border-maroon/40 bg-maroon/[0.05]" : "border-line bg-card"}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <strong className="font-serif text-xl font-bold text-ink">
              {dollarsFromCents(totalCents)} of {dollarsFromCents(plan.budget_cents)} budget
            </strong>
            <Badge tone={over > 0 ? "maroon" : "green"}>{over > 0 ? `${dollarsFromCents(over)} over` : "Within budget"}</Badge>
          </div>
          {unpriced.length ? (
            <p className="mt-2 text-xs text-ink-soft">
              Not counted yet: {unpriced.map((s) => categoryLabel(s)).join(", ")} — priced on request.
            </p>
          ) : null}
        </div>

        <ul className="mt-4 grid gap-3">
          {plan.slots.map((s) => {
            const shown = shownPackage(s, swaps);
            if (!shown) {
              return (
                <li key={s.slot} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line p-4">
                  <strong className="text-sm text-ink">No {categoryLabel(s.slot).toLowerCase()} vendor fits this yet</strong>
                  <LinkButton size="md" variant="ghost" href={`/marketplace?category=${encodeURIComponent(s.slot)}`}>
                    Browse {categoryLabel(s.slot)}
                  </LinkButton>
                </li>
              );
            }
            const isAdded = !!added[s.slot];
            return (
              <li key={s.slot} aria-label={categoryLabel(s.slot)} className="rounded-2xl border border-line bg-card p-4">
                <p className="text-[0.72rem] font-bold uppercase tracking-[0.1em] text-gold">{categoryLabel(s.slot)}</p>
                <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
                  <PackageSummary pkg={shown} />
                  {isAdded ? (
                    <span className="flex items-center gap-3">
                      <Badge tone="green">Added</Badge>
                      <button type="button" disabled={busy} onClick={() => undo(s.slot)} className="text-sm font-semibold text-ink-soft hover:text-ink">
                        Undo
                      </button>
                    </span>
                  ) : shown.on_event ? (
                    <Badge tone="neutral">On your event</Badge>
                  ) : (
                    <Button size="md" disabled={busy} onClick={() => add([s.slot])}>
                      Add
                    </Button>
                  )}
                </div>
                {!isAdded && choices(s, swaps).length ? (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                    <span className="text-xs text-ink-soft">Or:</span>
                    {choices(s, swaps).map((o) => (
                      <button
                        key={o.service_id}
                        type="button"
                        onClick={() => setSwaps({ ...swaps, [s.slot]: o.service_id })}
                        className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-ink-soft hover:border-gold hover:text-ink"
                      >
                        {o.vendor_name ?? o.service_name} · {o.price_cents == null ? "on request" : dollarsFromCents(o.price_cents)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        {errorBox}

        <div className="fixed inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom))] z-30 border-t border-line bg-card/95 backdrop-blur desk:bottom-0">
          <div className="mx-auto flex w-[min(860px,100%-2rem)] flex-wrap items-center justify-between gap-3 py-3">
            <small className="text-xs text-ink-soft">Added vendors wait in your event as Ready to send.</small>
            {addable.length ? (
              <Button disabled={busy} onClick={() => add(addable)}>
                {busy ? "Adding…" : addedCount ? `Add the other ${addable.length}` : "Add all"}
              </Button>
            ) : (
              <Button onClick={() => router.push(back)}>Back to {event.name}</Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-[min(640px,100%-2rem)] py-6 desk:py-10">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => (at > 0 ? setStep(steps[at - 1]) : router.push(back))}
          aria-label={at > 0 ? "Previous step" : "Back to event"}
          className="grid size-9 place-items-center rounded-full border border-line text-ink-soft"
        >
          ←
        </button>
        <span className="text-sm text-ink-soft">
          {at + 1} of {steps.length}
        </span>
        <Link href={back} className="text-sm font-semibold text-ink-soft hover:text-ink">
          Cancel
        </Link>
      </div>

      {step === "details" ? (
        <>
          <p className="eyebrow mt-7">The details</p>
          <h1 className="mt-3 font-serif text-[1.9rem] font-bold leading-[1.1] tracking-[-0.03em] text-ink">Who&apos;s coming, and where?</h1>
          {loaded.functions.length > 1 ? (
            <label className="mt-5 block">
              <span className="mb-1.5 block text-sm font-medium text-ink-soft">Which part of {event.name}?</span>
              <select
                value={fn?.function_id ?? ""}
                onChange={(e) => pickFunction(e.target.value)}
                className="w-full rounded-xl border border-line bg-card px-3 py-2.5 text-sm"
              >
                {loaded.functions.map((f) => (
                  <option key={f.function_id} value={f.function_id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="mt-5 block">
            <span className="mb-1.5 block text-sm font-medium text-ink-soft">Guests</span>
            <input
              type="number"
              min={1}
              value={guestText}
              onChange={(e) => setGuests(e.target.value)}
              className="w-full rounded-xl border border-line bg-card px-3 py-2.5 text-sm"
            />
          </label>
          <p className="mb-1.5 mt-5 text-sm font-medium text-ink-soft">
            Where it is{needsAddress ? "" : " (optional — we'll use your venue)"}
          </p>
          <AddressFields value={addressValue} onChange={setAddress} showGaps={showGaps} />
          {askPerformers ? (
            <label className="mt-5 block">
              <span className="mb-1.5 block text-sm font-medium text-ink-soft">Performers (optional)</span>
              <input
                type="number"
                min={1}
                value={performers}
                onChange={(e) => setPerformers(e.target.value)}
                className="w-full rounded-xl border border-line bg-card px-3 py-2.5 text-sm"
              />
              <span className="mt-1 block text-xs text-ink-faint">
                How many dhol players or dancers, so their packages can be priced.
              </span>
            </label>
          ) : null}
        </>
      ) : step === "budget" ? (
        <>
          <p className="eyebrow mt-7">Budget</p>
          <h1 className="mt-3 font-serif text-[1.9rem] font-bold leading-[1.1] tracking-[-0.03em] text-ink">What should this cover?</h1>
          <p className="mt-2 text-ink-soft">
            One vendor for each of your {open.length} open {open.length === 1 ? "slot" : "slots"}, within this amount.
          </p>
          <label className="mt-5 flex items-center justify-between gap-4 rounded-xl border border-line bg-card px-4 py-3 focus-within:border-gold">
            <small className="text-[0.72rem] font-semibold text-ink-soft">Total vendor budget</small>
            <span className="flex items-center gap-1 font-serif text-xl font-bold text-ink">
              $
              <input
                type="number"
                min={0}
                step={500}
                aria-label="Total vendor budget"
                value={budgetText}
                onChange={(e) => setBudget(e.target.value)}
                className="w-28 bg-transparent text-right outline-none"
              />
            </span>
          </label>
        </>
      ) : step === "traditions" ? (
        <>
          <p className="eyebrow mt-7">Traditions</p>
          <h1 className="mb-5 mt-3 font-serif text-[1.9rem] font-bold leading-[1.1] tracking-[-0.03em] text-ink">Which traditions are you following?</h1>
          <WordPicker
            label="Traditions"
            hint="Pick any, or none."
            words={taxonomy?.traditions ?? []}
            value={chosenTraditions}
            onChange={setTraditions}
          />
        </>
      ) : (
        <>
          <p className="eyebrow mt-7">The look</p>
          <h1 className="mt-3 font-serif text-[1.9rem] font-bold leading-[1.1] tracking-[-0.03em] text-ink">Heart the photos that feel like you</h1>
          <p className="mt-2 text-ink-soft">Up to {MAX_PHOTOS}, or skip this.</p>
          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {loaded.board.map((img) => {
              const on = picks.includes(img.image_id);
              return (
                <button
                  key={img.image_id}
                  type="button"
                  aria-pressed={on}
                  aria-label={`Photo: ${img.words.join(", ")}`}
                  onClick={() => setPhotos(toggleWord(picks, img.image_id, MAX_PHOTOS))}
                  className={`relative overflow-hidden rounded-xl border-2 ${on ? "border-gold" : "border-transparent"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- static export, no image optimizer */}
                  <img src={img.image_url} alt="" className="aspect-square w-full object-cover" />
                  {on ? (
                    <span aria-hidden="true" className="absolute right-2 top-2 rounded-full bg-card px-2 text-gold">
                      ♥
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {picks.length >= MAX_PHOTOS ? <p className="mt-2 text-xs text-ink-faint">That&apos;s {MAX_PHOTOS}. Tap one to swap it out.</p> : null}
        </>
      )}

      {errorBox}

      <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-[0.8rem] text-ink-soft">Nothing is sent to vendors until you choose.</span>
        <span className="flex gap-2">
          {step === "photos" ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setPhotos([]);
                setError(null);
                setBusy(true);
                updateEvent(event.event_id, { vibe_picks: [] })
                  .then(suggest, (err) => setError(errorText(err)))
                  .finally(() => setBusy(false));
              }}
            >
              Skip
            </Button>
          ) : null}
          <Button disabled={busy} onClick={next}>
            {at < steps.length - 1 ? "Continue" : "Suggest vendors"}
          </Button>
        </span>
      </div>
    </div>
  );
}

function PackageSummary({ pkg }: { pkg: SuggestedPackage }) {
  return (
    <div className="min-w-0">
      <h2 className="font-serif text-lg font-bold tracking-[-0.02em] text-ink">{pkg.vendor_name ?? pkg.service_name}</h2>
      <p className="text-sm text-ink-soft">{pkg.service_name}</p>
      <p className="mt-1.5 text-sm">
        <strong className="text-ink">
          {priceNote(pkg)?.replaces
            ? priceNote(pkg)!.text
            : pkg.price_cents == null
              ? "Priced on request"
              : dollarsFromCents(pkg.price_cents)}
        </strong>
        {pkg.rating > 0 ? <span className="ml-3 text-gold">★ {pkg.rating.toFixed(1)}</span> : null}
        <span className="ml-3 text-ink-faint">{Math.round(pkg.distance_miles)} mi away</span>
      </p>
      {priceNote(pkg) && !priceNote(pkg)!.replaces ? (
        <p className="mt-1 text-xs text-ink-faint">{priceNote(pkg)!.text}</p>
      ) : null}
      {pkg.stretched ? (
        <p className="mt-1 text-xs text-ink-soft">Farther than they usually travel ({Math.round(pkg.usual_radius_miles)} mi) — ask first.</p>
      ) : null}
      {pkg.matched_vibes.length ? <p className="mt-1 text-xs italic text-ink-soft">Matches your {pkg.matched_vibes.join(", ")} look</p> : null}
      <Link href={`/vendor?id=${pkg.vendor_id}`} className="mt-1 inline-block text-sm font-semibold text-gold hover:underline">
        See vendor
      </Link>
    </div>
  );
}
