// What each import flag means, in words an admin acts on (backend
// listing_service.import_batch). The research batch's own notes come through
// as they were written.

export function flagLabel(flag: string): string {
  if (flag === "check_pin") return "Check the pin: it's the ZIP or town center";
  if (flag === "needs_town") return "No town: pick one before approving";
  if (flag === "instagram_taken") return "Its Instagram handle is on another vendor (kept in the notes)";
  if (flag.startsWith("possible_duplicate:")) return "Might be a duplicate of another vendor";
  return flag;
}

export function duplicateOf(flags: string[]): string | null {
  const f = flags.find((x) => x.startsWith("possible_duplicate:"));
  return f ? f.slice("possible_duplicate:".length) : null;
}

export const METROS: { key: string; label: string }[] = [
  { key: "nj", label: "New Jersey" },
  { key: "bay_area", label: "Bay Area" },
];

export function metroLabel(key: string | null | undefined): string {
  return METROS.find((m) => m.key === key)?.label ?? key ?? "No metro";
}
