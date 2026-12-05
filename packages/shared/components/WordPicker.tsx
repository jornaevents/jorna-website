"use client";

// Pick words from a fixed list (GET /taxonomy's vibe words or traditions),
// as chips. A limit, when there is one, is said up front and again when it's
// reached, instead of a tap that silently does nothing.

import { toggleWord, type TaxonomyWord } from "../lib/taxonomy";
import { Chip } from "./ui";

export function WordPicker({
  label,
  hint,
  words,
  value,
  onChange,
  max,
}: {
  label: string;
  hint?: string;
  words: TaxonomyWord[];
  value: string[];
  onChange: (next: string[]) => void;
  max?: number;
}) {
  const full = max !== undefined && value.length >= max;
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1.5 text-sm font-medium text-ink-soft">
        {label}
        {max !== undefined ? <span className="font-normal text-ink-faint"> · up to {max}</span> : null}
      </p>
      <div className="flex flex-wrap gap-2">
        {words.map((w) => (
          <Chip key={w.key} active={value.includes(w.key)} onClick={() => onChange(toggleWord(value, w.key, max))}>
            {w.label}
          </Chip>
        ))}
      </div>
      {full ? (
        <p className="mt-1 text-xs text-ink-faint">That&apos;s {max}. Tap one to swap it out.</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-ink-faint">{hint}</p>
      ) : null}
    </div>
  );
}
