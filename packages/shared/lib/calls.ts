// Audio calls in a vendor–client chat (backend DECISIONS #62): the API, the
// socket frames a call sends, and the small rules both apps share. The audio
// itself is lib/callSession; the screens are components/calls.

import { API_BASE, apiFetch, currentAccessToken } from "./api";

export type CallStatus = "ringing" | "live" | "ended" | "declined" | "missed";

export interface CallInfo {
  call_id: string;
  conversation_id: string;
  caller_user_id: string;
  callee_user_id: string;
  status: CallStatus;
  /** Being recorded: decided on answer, false once anyone stops it. */
  recording: boolean;
  message_id?: string | null;
  created_at: string;
  answered_at?: string | null;
  /** When either browser reported the audio connected. */
  connected_at?: string | null;
  ended_at?: string | null;
  duration_seconds?: number | null;
  /** On calls from /calls/incoming. */
  caller_name?: string;
}

export type CallFrame =
  | { type: "call"; event: "ringing" | "accepted" | "declined" | "ended" | "missed"; call: CallInfo }
  | { type: "call_signal"; call_id: string; from_user_id: string; data: CallSignal };

/** What one browser sends the other to set up the connection. */
export type CallSignal =
  | { kind: "offer"; sdp: string }
  | { kind: "answer"; sdp: string }
  | { kind: "ice"; candidate: RTCIceCandidateInit };

export function startCall(conversationId: string, consent: boolean) {
  return apiFetch<{ call: CallInfo; ice_servers: RTCIceServer[] }>(`/conversations/${conversationId}/calls`, {
    method: "POST",
    body: { consent },
  });
}

export function answerCall(callId: string, consent: boolean) {
  return apiFetch<{ call: CallInfo; ice_servers: RTCIceServer[] }>(`/calls/${callId}/answer`, {
    method: "POST",
    body: { consent },
  });
}

export function declineCall(callId: string) {
  return apiFetch<{ call: CallInfo }>(`/calls/${callId}/decline`, { method: "POST" });
}

export function endCall(callId: string) {
  return apiFetch<{ call: CallInfo }>(`/calls/${callId}/end`, { method: "POST" });
}

/** This browser's audio connected (backend DECISIONS #66): a call answered
 * but never connected is ended after two minutes, so it can't block the chat. */
/** Either person stops recording (backend DECISIONS #68): the call goes on,
 * and what was recorded is deleted. */
export function stopRecording(callId: string) {
  return apiFetch<{ call: CallInfo }>(`/calls/${callId}/stop-recording`, { method: "POST" });
}

export function markCallConnected(callId: string) {
  return apiFetch<{ call: CallInfo }>(`/calls/${callId}/connected`, { method: "POST" });
}

/** The chat's ringing or live call, if any. */
export function activeCall(conversationId: string) {
  return apiFetch<{ call: CallInfo | null }>(`/conversations/${conversationId}/calls/active`);
}

export function sendCallSignal(callId: string, data: CallSignal) {
  return apiFetch<{ relayed: boolean }>(`/calls/${callId}/signal`, { method: "POST", body: { data } });
}

export function getCall(callId: string) {
  return apiFetch<CallInfo>(`/calls/${callId}`);
}

export function incomingCalls() {
  return apiFetch<{ calls: CallInfo[] }>("/calls/incoming");
}

/** A chat can be called from once it's one vendor and one client, and the
 *  client has sent the inquiry form (backend DECISIONS #54, #62). */
export function canCall(conversation: {
  vendor_id?: string | null;
  members?: unknown[] | null;
  member_count?: number | null;
  has_inquiry?: boolean | null;
} | null | undefined): boolean {
  if (!conversation?.vendor_id || conversation.has_inquiry !== true) return false;
  const count = conversation.members?.length ?? conversation.member_count ?? 0;
  return count === 2;
}

/** "0:42", "12:05", "1:02:09". */
export function formatCallTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** The conversation socket, for a call's frames only. The chat thread opens
 *  its own for messages; a call keeps going while you move around the app,
 *  so it can't borrow the thread's. Reconnects with capped backoff. */
export function openCallSocket(
  conversationId: string,
  handlers: { onFrame: (frame: CallFrame) => void; onOpen?: () => void },
): { close: () => void } {
  let ws: WebSocket | null = null;
  let closedByUs = false;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    const token = currentAccessToken();
    if (!token) return;
    try {
      ws = new WebSocket(
        `${API_BASE.replace(/^http/, "ws")}/conversations/ws/${conversationId}?token=${encodeURIComponent(token)}`,
      );
    } catch {
      schedule();
      return;
    }
    ws.onopen = () => {
      retry = 0;
      handlers.onOpen?.();
    };
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data?.type === "call" || data?.type === "call_signal") handlers.onFrame(data as CallFrame);
      } catch {
        /* not a call frame */
      }
    };
    ws.onclose = () => {
      if (!closedByUs) schedule();
    };
    ws.onerror = () => ws?.close();
  };
  const schedule = () => {
    if (closedByUs) return;
    retry += 1;
    timer = setTimeout(connect, Math.min(500 * 2 ** retry, 8000));
  };
  connect();
  return {
    close() {
      closedByUs = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    },
  };
}
