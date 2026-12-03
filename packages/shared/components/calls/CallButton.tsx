"use client";

// Call, in a chat's header (backend DECISIONS #62). Shown only in a chat
// that can be called from: one vendor and one client, after the client's
// inquiry. Starts the call through CallProvider, which asks about recording.

import { canCall } from "../../lib/calls";
import { useCalls } from "./CallProvider";

export function CallButton({
  conversation,
  name,
  className = "",
}: {
  conversation: Parameters<typeof canCall>[0] & { conversation_id: string };
  /** Who's being called, as the chat names them. */
  name: string;
  className?: string;
}) {
  const { enabled, phase, conversationId, start } = useCalls();
  if (!enabled || !conversation || !canCall(conversation)) return null;
  const busy = phase !== "idle" && phase !== "ended";
  const here = busy && conversationId === conversation.conversation_id;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => start({ conversationId: conversation.conversation_id, name })}
      title={here ? "On a call" : busy ? "You're on another call" : `Call ${name}`}
      className={`inline-flex items-center gap-1.5 rounded-full border border-card-edge px-3 py-1 text-xs font-semibold text-ink-soft hover:border-gold hover:text-ink disabled:opacity-50 ${className}`}
    >
      <span aria-hidden="true">☎</span>
      {here ? "On a call" : "Call"}
    </button>
  );
}
