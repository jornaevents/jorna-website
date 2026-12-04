// The client's requests as an optional section of the contract: the inquiry
// note (Contract Builder from Chat, A7) and requests from a call (Use in From
// your calls). The vendor adds it, then keeps, edits or removes it like any
// other section: nothing reaches the contract without them choosing it.

import { insertClause, type ClauseDraft, type Draft } from "@jorna/shared/lib/contractDraft";

export const SPECIAL_REQUESTS_TITLE = "Special requests";

/** The section, in the client's own words. Null for an empty note. */
export function specialRequestsClause(note: string | null | undefined): Omit<ClauseDraft, "key"> | null {
  const body = (note ?? "").trim();
  return body ? { title: SPECIAL_REQUESTS_TITLE, body } : null;
}

/** Whether the contract already has it, so it isn't offered twice. */
export function hasSpecialRequests(draft: Draft): boolean {
  return specialRequestsOf(draft) !== undefined;
}

function specialRequestsOf(draft: Draft): ClauseDraft | undefined {
  return draft.clauses.find((c) => c.title.trim().toLowerCase() === SPECIAL_REQUESTS_TITLE.toLowerCase());
}

/** One request on the Special requests section: a new line on the section if
 *  the contract has one, else a new section. Null when it's already there. */
export function addSpecialRequest(draft: Draft, request: string): Partial<Draft> | null {
  const text = request.trim();
  if (!text) return null;
  const section = specialRequestsOf(draft);
  if (!section) return insertClause(draft, { title: SPECIAL_REQUESTS_TITLE, body: text });
  if (section.body.toLowerCase().includes(text.toLowerCase())) return null;
  const body = section.body.trim() ? `${section.body.trimEnd()}\n${text}` : text;
  return { clauses: draft.clauses.map((c) => (c.key === section.key ? { ...c, body } : c)) };
}
