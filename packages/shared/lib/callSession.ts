// One audio call's connection, browser to browser (backend DECISIONS #62).
// The caller makes the offer once the other side has answered; the other
// side answers it. ICE candidates go both ways as they're found, and any that
// arrive before the other side's description are held until it does.

import type { CallSignal } from "./calls";

export type ConnectionState = "new" | "connecting" | "connected" | "failed" | "closed";

/** The microphone, asked for before anyone is rung, so a refused permission
 *  fails here rather than after the other person picked up. */
export function getMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new Error("This browser can't make calls."));
  }
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
}

export class CallSession {
  private pc: RTCPeerConnection;
  private pending: RTCIceCandidateInit[] = [];
  private remoteSet = false;
  private audio: HTMLAudioElement;
  private closed = false;

  constructor(
    iceServers: RTCIceServer[],
    readonly local: MediaStream,
    private send: (signal: CallSignal) => Promise<unknown>,
    private onState: (state: ConnectionState) => void,
  ) {
    this.pc = new RTCPeerConnection({ iceServers });
    for (const track of local.getAudioTracks()) this.pc.addTrack(track, local);
    this.audio = document.createElement("audio");
    this.audio.autoplay = true;
    this.pc.ontrack = (ev) => {
      this.audio.srcObject = ev.streams[0] ?? new MediaStream([ev.track]);
      void this.audio.play().catch(() => {
        /* autoplay blocked until the next tap; the call still connects */
      });
    };
    this.pc.onicecandidate = (ev) => {
      if (ev.candidate) void this.send({ kind: "ice", candidate: ev.candidate.toJSON() }).catch(() => {});
    };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      if (s === "connected") this.onState("connected");
      else if (s === "failed") this.onState("failed");
      else if (s === "connecting") this.onState("connecting");
    };
  }

  /** The caller, once the other side has answered. */
  async offer(): Promise<void> {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await this.send({ kind: "offer", sdp: offer.sdp ?? "" });
  }

  async handle(signal: CallSignal): Promise<void> {
    if (this.closed) return;
    if (signal.kind === "offer") {
      await this.pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
      await this.flush();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      await this.send({ kind: "answer", sdp: answer.sdp ?? "" });
    } else if (signal.kind === "answer") {
      if (this.pc.signalingState !== "have-local-offer") return;
      await this.pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
      await this.flush();
    } else if (signal.kind === "ice") {
      if (!this.remoteSet) this.pending.push(signal.candidate);
      else await this.pc.addIceCandidate(signal.candidate).catch(() => {});
    }
  }

  private async flush() {
    this.remoteSet = true;
    const queued = this.pending.splice(0);
    for (const c of queued) await this.pc.addIceCandidate(c).catch(() => {});
  }

  setMuted(muted: boolean) {
    for (const track of this.local.getAudioTracks()) track.enabled = !muted;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const track of this.local.getTracks()) track.stop();
    this.pc.close();
    this.audio.srcObject = null;
    this.onState("closed");
  }
}
