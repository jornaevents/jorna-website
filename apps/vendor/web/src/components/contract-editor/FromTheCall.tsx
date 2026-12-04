"use client";

// "From the call" beside the contract (voice calls step 6, backend DECISIONS
// #64): what the chat's calls said, each finding with who said it and the few
// lines it rests on — the vendor's only view of a transcript. Use puts one on
// the contract; Use all takes the agreed ones. Nothing changes until a tap.

import { useState } from "react";
import type { Draft } from "@jorna/shared/lib/contractDraft";
import {
  FIELD_LABEL,
  STATUS_TEXT,
  findingLabel,
  type CallFinding,
  type CallFindings,
  type FindingStatus,
} from "@/lib/callFindings";
import { countUse } from "@/lib/jorna";

const STATUS_TONE: Record<FindingStatus, string> = {
  agreed: "bg-green/10 text-green",
  proposed_by_client: "bg-gold/15 text-ink",
  proposed_by_vendor: "bg-gold/15 text-ink",
  turned_down: "bg-panel text-ink-faint",
  unresolved: "bg-panel text-ink-soft",
};

export function FromTheCall({
  data,
  patchFor,
  allAgreed,
  onUse,
}: {
  data: CallFindings;
  /** What Use would change on the contract as it stands (lib/callFindings);
   *  null leaves the finding without a Use button. */
  patchFor: (f: CallFinding) => Partial<Draft> | null;
  /** Use all: the agreed findings, applied in turn, or null. */
  allAgreed: () => { patch: Partial<Draft>; used: CallFinding[] } | null;
  onUse: (patch: Partial<Draft>) => void;
}) {
  const [used, setUsed] = useState<Set<string>>(() => new Set());
  const { findings, open_questions: questions, pending } = data;
  if (findings.length === 0 && questions.length === 0 && !pending) return null;
  const all = allAgreed();
  const count = findings.length;

  return (
    <details
      open
      className="mt-3 rounded-lg border border-card-edge bg-card text-sm"
      onToggle={(e) => {
        if (e.currentTarget.open) countUse({ name: "call_findings_opened", props: { count } });
      }}
    >
      <summary className="cursor-pointer px-3 py-2.5 font-semibold text-ink">
        From your calls{count ? ` · ${count} ${count === 1 ? "detail" : "details"}` : ""}
      </summary>
      <div className="grid gap-3 border-t border-line-soft px-3 py-3">
        {pending ? (
          <p role="status" className="text-xs text-ink-soft">
            A call is still being transcribed. Its details show here in a few minutes.
          </p>
        ) : null}
        {all ? (
          <button
            type="button"
            onClick={() => {
              onUse(all.patch);
              setUsed((s) => {
                const next = new Set(s);
                for (const f of all.used) next.add(f.finding_id);
                return next;
              });
              for (const f of all.used) countUse({ name: "call_finding_used", props: { field: f.field, how: "all" } });
            }}
            className="justify-self-start rounded-full bg-maroon px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
          >
            Use all agreed ({all.used.length})
          </button>
        ) : null}
        {count ? (
          <ul aria-label="From your calls" className="grid gap-3">
            {findings.map((f) => {
              const done = used.has(f.finding_id);
              const patch = done ? null : patchFor(f);
              return (
                <li key={f.finding_id} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`text-ink ${f.status === "turned_down" ? "line-through opacity-60" : ""}`}>
                      <span className="text-ink-faint">{FIELD_LABEL[f.field]}:</span> {findingLabel(f)}
                      <span className={`ml-2 rounded-full px-2 py-0.5 text-[0.68rem] font-bold ${STATUS_TONE[f.status]}`}>
                        {STATUS_TEXT[f.status]}
                      </span>
                    </p>
                    {f.lines.length ? (
                      <ul className="mt-1 grid gap-0.5">
                        {f.lines.map((line, i) => (
                          <li key={i} className="text-xs text-ink-soft">
                            <span className="font-semibold">{line.speaker === "vendor" ? "You" : "Client"}</span>{" "}
                            <span className="text-ink-faint">{line.at}</span> &ldquo;{line.text}&rdquo;
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  {patch || done ? (
                    <button
                      type="button"
                      disabled={done}
                      aria-label={`Use ${findingLabel(f)}`}
                      onClick={() => {
                        if (!patch) return;
                        onUse(patch);
                        setUsed((s) => new Set(s).add(f.finding_id));
                        countUse({ name: "call_finding_used", props: { field: f.field, how: "one" } });
                      }}
                      className="shrink-0 rounded-full border border-card-edge px-3 py-1 text-xs font-semibold text-ink hover:border-gold disabled:opacity-60"
                    >
                      {done ? "Used" : "Use"}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {questions.length ? (
          <div>
            <p className="text-xs font-semibold text-ink">Still to settle</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-ink-soft">
              {questions.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
