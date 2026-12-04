"use client";

// Audio calls, app-wide (backend DECISIONS #62). Mounted once in each app's
// layout, so a call keeps going while you move between pages, and a call
// rings on any page: web push is off in production, so this asks
// /calls/incoming every few seconds instead. Chat headers only hold a Call
// button (CallButton), which starts a call through this.
//
// Calls are recorded by default (backend DECISIONS #68): the Terms say so,
// and every call shows RECORDING_NOTICE before and during it. Either person
// can stop recording at any time; the call goes on, and what was recorded
// is deleted.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../lib/api";
import { CALLS_ENABLED } from "../../lib/flags";
import {
  activeCall,
  answerCall,
  declineCall,
  stopRecording,
  endCall,
  formatCallTime,
  getCall,
  incomingCalls,
  markCallConnected,
  openCallSocket,
  sendCallSignal,
  startCall,
  type CallFrame,
  type CallInfo,
  type CallSignal,
} from "../../lib/calls";
import { CallSession, getMicrophone, type ConnectionState } from "../../lib/callSession";
import { CallRecorder } from "../../lib/callRecorder";

export type CallPhase =
  | "idle"
  // The chat already has a call this window isn't in (another tab, another
  // device, or one that never connected): offer to end it first.
  | "occupied"
  // Checking the chat, getting the microphone, ringing out.
  | "starting"
  | "ringing-out"
  | "incoming"
  | "connecting"
  | "live"
  | "ended";

export interface CallTarget {
  conversationId: string;
  /** Who's being called, as the chat names them. */
  name: string;
}

interface CallContextValue {
  enabled: boolean;
  phase: CallPhase;
  /** The chat the current call is in, if any. */
  conversationId: string | null;
  start: (target: CallTarget) => void;
}

const CallContext = createContext<CallContextValue>({
  enabled: false,
  phase: "idle",
  conversationId: null,
  start: () => {},
});

export function useCalls() {
  return useContext(CallContext);
}

// The notice every call shows (backend DECISIONS #68, CALL_CONSENT_VERSION):
// the Terms say calls are recorded, and staying on after this is the consent.
export const RECORDING_NOTICE =
  "This call is recorded and transcribed to suggest contract details. Either of you can stop recording.";

const POLL_INCOMING_MS = 4000;
const POLL_CALL_MS = 3000;
const SOCKET_WAIT_MS = 4000;
// "Connecting…" this long means the browsers can't reach each other: hang up
// rather than leave both people waiting (backend DECISIONS #66).
const CONNECT_TIMEOUT_MS = 30_000;

function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError")) {
    return "Allow microphone access to make calls.";
  }
  if (err instanceof DOMException && err.name === "NotFoundError") return "No microphone found.";
  return err instanceof Error && err.message ? err.message : fallback;
}

export function CallProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const enabled = CALLS_ENABLED && Boolean(userId);
  const [phase, setPhaseState] = useState<CallPhase>("idle");
  const [call, setCall] = useState<CallInfo | null>(null);
  const [peer, setPeer] = useState("");
  const [target, setTarget] = useState<CallTarget | null>(null);
  const [muted, setMuted] = useState(false);
  const [liveSince, setLiveSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The chat's call this window isn't part of, while "occupied" asks about it.
  const [occupied, setOccupied] = useState<CallInfo | null>(null);
  // Someone stopped recording on this call (either side).
  const [optedOut, setOptedOut] = useState(false);

  const phaseRef = useRef<CallPhase>("idle");
  const callRef = useRef<CallInfo | null>(null);
  const peerRef = useRef("");
  const session = useRef<CallSession | null>(null);
  const socket = useRef<{ close: () => void } | null>(null);
  // Your own side of a recorded call (backend DECISIONS #63).
  const recorder = useRef<CallRecorder | null>(null);
  // Signals that arrive before the session exists (the offer can beat the
  // answer's reply back to us).
  const early = useRef<CallSignal[]>([]);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setPhase = useCallback((p: CallPhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  const finish = useCallback(
    (message: string | null) => {
      // Stopped before the microphone is, so its last piece goes up marked
      // final; the upload finishes on its own after the call screen closes.
      const rec = recorder.current;
      recorder.current = null;
      if (rec) void rec.stop();
      session.current?.close();
      session.current = null;
      socket.current?.close();
      socket.current = null;
      callRef.current = null;
      early.current = [];
      setCall(null);
      setTarget(null);
      setMuted(false);
      setOptedOut(false);
      setLiveSince(null);
      setBusy(false);
      setNotice(message);
      setPhase(message ? "ended" : "idle");
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (message) {
        noticeTimer.current = setTimeout(() => {
          if (phaseRef.current === "ended") {
            setPhase("idle");
            setNotice(null);
          }
        }, 4000);
      }
    },
    [setPhase],
  );

  const onConnection = useCallback(
    (state: ConnectionState) => {
      if (state === "connected" && phaseRef.current !== "live") {
        setPhase("live");
        setLiveSince(Date.now());
        const c = callRef.current;
        if (c) void markCallConnected(c.call_id).catch(() => {});
        if (c?.recording && session.current && !recorder.current) {
          const rec = new CallRecorder(c.call_id);
          recorder.current = rec;
          // A browser that can't record still says its side is done, so
          // the transcript doesn't wait on it.
          if (!rec.start(session.current.local)) void rec.stop();
        }
      } else if (state === "failed") {
        const c = callRef.current;
        if (c) void endCall(c.call_id).catch(() => {});
        finish("The call dropped.");
      }
    },
    [finish, setPhase],
  );

  // The call record moved on (a socket frame or a poll).
  const applyCall = useCallback(
    (c: CallInfo) => {
      const current = callRef.current;
      if (!current || c.call_id !== current.call_id) return;
      callRef.current = c;
      setCall(c);
      // The other side stopped recording: send nothing more.
      if (!c.recording && c.status === "live" && recorder.current) {
        recorder.current.discard();
        recorder.current = null;
        setOptedOut(true);
      }
      const mine = c.caller_user_id === userId;
      if (c.status === "live" && mine && phaseRef.current === "ringing-out") {
        setPhase("connecting");
        void session.current?.offer().catch(() => {
          void endCall(c.call_id).catch(() => {});
          finish("Couldn't connect the call.");
        });
      } else if (c.status === "declined") {
        finish(mine ? `${peerRef.current} declined` : null);
      } else if (c.status === "missed") {
        finish(mine ? "No answer" : `Missed call from ${peerRef.current}`);
      } else if (c.status === "ended") {
        finish("Call ended");
      }
    },
    [finish, setPhase, userId],
  );

  const onFrame = useCallback(
    (frame: CallFrame) => {
      const current = callRef.current;
      if (!current) return;
      if (frame.type === "call_signal") {
        if (frame.call_id !== current.call_id || frame.from_user_id === userId) return;
        if (session.current) void session.current.handle(frame.data).catch(() => {});
        else early.current.push(frame.data);
        return;
      }
      applyCall(frame.call);
    },
    [applyCall, userId],
  );

  const openSocket = useCallback(
    (conversationId: string) =>
      new Promise<void>((resolve) => {
        socket.current?.close();
        const timer = setTimeout(resolve, SOCKET_WAIT_MS);
        socket.current = openCallSocket(conversationId, {
          onFrame,
          onOpen: () => {
            clearTimeout(timer);
            resolve();
          },
        });
      }),
    [onFrame],
  );

  const makeSession = useCallback(
    (iceServers: RTCIceServer[], stream: MediaStream, callId: string) => {
      const s = new CallSession(iceServers, stream, (signal) => sendCallSignal(callId, signal), onConnection);
      session.current = s;
      for (const signal of early.current.splice(0)) void s.handle(signal).catch(() => {});
      return s;
    },
    [onConnection],
  );

  // ── Outgoing ───────────────────────────────────────────────────────

  // Not a useCallback: it hands off to placeCall, which uses this render's
  // socket and session helpers.
  function start(t: CallTarget) {
    if (!enabled || phaseRef.current !== "idle") return;
    setTarget(t);
    setPeer(t.name);
    peerRef.current = t.name;
    setNotice(null);
    setOptedOut(false);
    setPhase("starting");
    // A call this window isn't in (the chat shows "in progress") would
    // refuse the new one: ask about it first.
    activeCall(t.conversationId)
      .then(({ call: other }) => {
        if (phaseRef.current !== "starting") return;
        if (other) {
          setOccupied(other);
          setPhase("occupied");
        } else placeCall(t);
      })
      .catch(() => {
        if (phaseRef.current === "starting") placeCall(t);
      });
  }

  function endOtherAndCall() {
    const other = occupied;
    const t = target;
    if (!other || !t) return;
    setBusy(true);
    endCall(other.call_id)
      .catch(() => {})
      .finally(() => {
        setOccupied(null);
        setBusy(false);
        if (phaseRef.current === "occupied") {
          setPhase("starting");
          placeCall(t);
        }
      });
  }

  function cancelOccupied() {
    setOccupied(null);
    finish(null);
  }

  function placeCall(t: CallTarget) {
    let stream: MediaStream | null = null;
    getMicrophone()
      .then((s) => {
        stream = s;
        return openSocket(t.conversationId);
      })
      .then(() => startCall(t.conversationId, true))
      .then((res) => {
        callRef.current = res.call;
        setCall(res.call);
        makeSession(res.ice_servers, stream!, res.call.call_id);
        setPhase("ringing-out");
      })
      .catch((err) => {
        for (const track of (stream as MediaStream | null)?.getTracks() ?? []) track.stop();
        finish(errorText(err, "Couldn't start the call."));
      });
  }

  // Either person, while it rings or runs (backend DECISIONS #68). The
  // backend deletes what was uploaded; nothing more is sent from here.
  function stopRec() {
    const c = callRef.current;
    if (!c) return;
    setOptedOut(true);
    recorder.current?.discard();
    recorder.current = null;
    stopRecording(c.call_id)
      .then((res) => {
        if (callRef.current?.call_id !== res.call.call_id) return;
        callRef.current = res.call;
        setCall(res.call);
      })
      .catch(() => {});
  }

  // ── Incoming ───────────────────────────────────────────────────────

  function pickUp() {
    const c = callRef.current;
    if (!c) return;
    setBusy(true);
    let stream: MediaStream | null = null;
    getMicrophone()
      .then((s) => {
        stream = s;
        // Listening before answering: the caller sends the offer as soon as
        // our answer lands, and it mustn't arrive to a closed socket.
        return openSocket(c.conversation_id);
      })
      .then(() => answerCall(c.call_id, true))
      .then((res) => {
        callRef.current = res.call;
        setCall(res.call);
        makeSession(res.ice_servers, stream!, res.call.call_id);
        setBusy(false);
        setPhase("connecting");
      })
      .catch((err) => {
        for (const track of (stream as MediaStream | null)?.getTracks() ?? []) track.stop();
        finish(errorText(err, "Couldn't answer the call."));
      });
  }

  function decline() {
    const c = callRef.current;
    if (c) void declineCall(c.call_id).catch(() => {});
    finish(null);
  }

  function hangUp() {
    const c = callRef.current;
    const wasLive = phaseRef.current === "live";
    if (c) void endCall(c.call_id).catch(() => {});
    finish(wasLive ? "Call ended" : null);
  }

  // A call ringing for me, from any page.
  useEffect(() => {
    if (!enabled || phase !== "idle") return;
    let cancelled = false;
    const check = () =>
      incomingCalls()
        .then(({ calls }) => {
          const c = calls[0];
          if (cancelled || !c || phaseRef.current !== "idle") return;
          callRef.current = c;
          setCall(c);
          const name = c.caller_name || "Someone";
          setPeer(name);
          peerRef.current = name;
          setNotice(null);
          setPhase("incoming");
        })
        .catch(() => {});
    const timer = setInterval(check, POLL_INCOMING_MS);
    void check();
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled, phase, setPhase]);

  // While it rings, the record's own state, in case a socket frame is missed:
  // answered, declined, or the caller gave up.
  useEffect(() => {
    if (phase !== "ringing-out" && phase !== "incoming") return;
    const timer = setInterval(() => {
      const c = callRef.current;
      if (!c) return;
      getCall(c.call_id).then(applyCall, () => {});
    }, POLL_CALL_MS);
    return () => clearInterval(timer);
  }, [phase, applyCall]);

  // Still "Connecting…" after CONNECT_TIMEOUT_MS: the browsers can't reach
  // each other. Hang up so neither side, nor the chat, is left waiting.
  useEffect(() => {
    if (phase !== "connecting") return;
    const timer = setTimeout(() => {
      if (phaseRef.current !== "connecting") return;
      const c = callRef.current;
      if (c) void endCall(c.call_id).catch(() => {});
      finish("Couldn't connect the call.");
    }, CONNECT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, finish]);

  // The clock on a live call.
  useEffect(() => {
    if (phase !== "live") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Signed out mid-call: hang up.
  useEffect(() => {
    if (userId) return;
    const c = callRef.current;
    if (c) void endCall(c.call_id).catch(() => {});
    session.current?.close();
    socket.current?.close();
  }, [userId]);

  const conversationId = call?.conversation_id ?? target?.conversationId ?? null;
  // Recorded unless someone stopped it. While it rings the backend hasn't
  // decided yet (it does on answer), so the notice shows from the start.
  const recordingOn =
    !optedOut &&
    (phase === "starting" || phase === "ringing-out" ? true : (phase === "connecting" || phase === "live") && !!call?.recording);
  const status =
    phase === "starting" || phase === "ringing-out"
      ? "Calling…"
      : phase === "connecting"
        ? "Connecting…"
        : phase === "live" && liveSince
          ? formatCallTime((now - liveSince) / 1000)
          : (notice ?? "");

  return (
    <CallContext.Provider value={{ enabled, phase, conversationId, start }}>
      {children}

      {phase === "occupied" ? (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="There's already a call in this chat"
            className="w-full max-w-md rounded-2xl border border-card-edge bg-card p-5 shadow-xl"
          >
            <h2 className="font-serif text-lg font-bold text-ink">There&apos;s already a call in this chat</h2>
            <p className="mt-2 text-sm text-ink-soft">
              It may be open in another tab or on another device, or it never connected. End it to start a new call
              with {peer}.
            </p>
            <div className="mt-5 grid gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={endOtherAndCall}
                className="rounded-full bg-maroon px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                End that call
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={cancelOccupied}
                className="px-4 py-2 text-sm font-semibold text-ink-soft hover:text-ink disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {phase === "incoming" ? (
        <div
          role="alertdialog"
          aria-label="Incoming call"
          className="fixed inset-x-3 top-3 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-card-edge bg-card p-3 shadow-xl"
        >
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-maroon text-white">
            ☎
          </span>
          <span className="grid min-w-0 flex-1">
            <strong className="truncate text-sm text-ink">{peer} is calling</strong>
            <span className="text-xs text-ink-soft">Calls are recorded and transcribed</span>
          </span>
          <button
            type="button"
            onClick={decline}
            className="rounded-full border border-card-edge px-3 py-1.5 text-xs font-semibold text-ink-soft hover:text-ink"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={pickUp}
            className="rounded-full bg-maroon px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
          >
            Answer
          </button>
        </div>
      ) : null}

      {phase === "starting" ||
      phase === "ringing-out" ||
      phase === "connecting" ||
      phase === "live" ||
      phase === "ended" ? (
        <div
          role="region"
          aria-label="Call"
          className="fixed inset-x-3 top-3 z-[60] mx-auto grid max-w-md gap-2 rounded-2xl border border-card-edge bg-card p-3 shadow-xl"
        >
          <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={`grid size-10 shrink-0 place-items-center rounded-full text-white ${phase === "live" ? "bg-green" : "bg-maroon"}`}
          >
            ☎
          </span>
          <span className="grid min-w-0 flex-1">
            <strong className="truncate text-sm text-ink">{peer}</strong>
            <span className="flex items-center gap-2 text-xs text-ink-soft">
              <span role="status">{status}</span>
              {recordingOn ? (
                <span className="inline-flex items-center gap-1 text-maroon">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                  Recording
                </span>
              ) : optedOut && phase !== "ended" ? (
                <span>Not recorded</span>
              ) : null}
            </span>
          </span>
          {phase === "live" || phase === "connecting" ? (
            <button
              type="button"
              aria-pressed={muted}
              onClick={() => {
                session.current?.setMuted(!muted);
                setMuted(!muted);
              }}
              className="rounded-full border border-card-edge px-3 py-1.5 text-xs font-semibold text-ink-soft hover:text-ink"
            >
              {muted ? "Unmute" : "Mute"}
            </button>
          ) : null}
          {phase === "ended" ? null : (
            <button
              type="button"
              onClick={hangUp}
              className="rounded-full bg-maroon px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
            >
              Hang up
            </button>
          )}
          </div>
          {recordingOn ? (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
              <span>{RECORDING_NOTICE}</span>
              {phase === "starting" ? null : (
                <button type="button" onClick={stopRec} className="font-semibold text-maroon hover:underline">
                  Stop recording
                </button>
              )}
            </p>
          ) : null}
        </div>
      ) : null}
    </CallContext.Provider>
  );
}
