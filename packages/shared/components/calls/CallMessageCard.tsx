// A call in the thread (message kind "call", backend DECISIONS #62): who
// called and how it went, as a centred line like other events in a chat.
// The backend keeps the card up to date as the call moves on.

export function CallMessageCard({ text, status }: { text: string; status?: string | null }) {
  const missed = status === "missed" || status === "declined";
  return (
    <div className="flex justify-center py-1">
      <span
        className={`inline-flex max-w-[85%] items-center gap-1.5 rounded-full bg-card px-3 py-1 text-center text-xs ${
          missed ? "text-maroon" : "text-ink-faint"
        }`}
      >
        <span aria-hidden="true">☎</span>
        {text}
      </span>
    </div>
  );
}
