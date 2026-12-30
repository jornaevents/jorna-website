"use client";

// "Import batch": the research file goes to the backend as it is, and the
// report says what became a draft, what needs a look and what was left out.

import { useState } from "react";
import { ApiError } from "@jorna/shared/lib/api";
import { Button } from "@jorna/shared/components/ui";
import { importListings, type ImportReport } from "@/lib/jorna";
import { flagLabel } from "./flags";

export function ImportPanel({ onImported }: { onImported: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setReport(null);
    let batch: unknown;
    try {
      batch = JSON.parse(await file.text());
    } catch {
      setError(`${file.name} isn't a JSON batch file.`);
      return;
    }
    setBusy(true);
    try {
      setReport(await importListings(batch));
      onImported();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The import didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-card-edge bg-card p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="serif text-lg text-ink">Import a research batch</h2>
          <p className="text-sm text-ink-faint">Every vendor in it becomes a hidden draft to review below.</p>
        </div>
        <label className="inline-flex cursor-pointer">
          <span className="rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white">
            {busy ? "Importing…" : "Import batch"}
          </span>
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              void pick(e.currentTarget.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
        </label>
      </div>
      {error ? <p className="mt-3 text-sm text-maroon">{error}</p> : null}
      {report ? (
        <div className="mt-4 grid gap-3 text-sm">
          <p className="text-ink">
            {report.created.length} draft{report.created.length === 1 ? "" : "s"} created,{" "}
            {report.flagged.length} with something to check, {report.skipped.length} left out.
          </p>
          {report.flagged.length ? (
            <ul className="grid gap-1">
              {report.flagged.map((f) => (
                <li key={f.vendor_id} className="text-ink-soft">
                  <span className="font-semibold text-ink">{f.business_name}</span>:{" "}
                  {f.review_flags.map(flagLabel).join("; ")}
                </li>
              ))}
            </ul>
          ) : null}
          {report.skipped.length ? (
            <ul className="grid gap-1">
              {report.skipped.map((s, i) => (
                <li key={i} className="text-ink-faint">
                  Left out {s.business_name ?? "an entry with no name"}: {s.reason}
                </li>
              ))}
            </ul>
          ) : null}
          <div>
            <Button variant="ghost" onClick={() => setReport(null)}>
              Done
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
