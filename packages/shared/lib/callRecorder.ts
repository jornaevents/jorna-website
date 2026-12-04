// Recording your own side of a call (backend DECISIONS #63). Only on a call
// both people agreed to record. Each browser records just its own
// microphone, so the transcript knows who said what, and uploads a piece
// every 30 seconds during the call: a tab closed mid-call loses at most the
// last piece. The backend transcribes once both sides are in, then deletes
// the audio.

import { apiUpload } from "./api";

export const PIECE_MS = 30_000;
const UPLOAD_TRIES = 3;
// Speech, not music: small pieces that keep a long call under the
// transcription service's file limit.
const BITS_PER_SECOND = 24_000;

/** The best format this browser records in: Opus in WebM (Chrome, Firefox),
 *  else MP4 (Safari). Null when it can't record at all. */
export function recordingType(isSupported: (type: string) => boolean = (t) => MediaRecorder.isTypeSupported(t)): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const type of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (isSupported(type)) return type;
  }
  return null;
}

export function uploadPiece(callId: string, piece: { seq: number; startedAtMs: number; final: boolean; blob: Blob | null }) {
  const form = new FormData();
  form.set("seq", String(piece.seq));
  form.set("started_at_ms", String(piece.startedAtMs));
  form.set("final", piece.final ? "true" : "false");
  if (piece.blob && piece.blob.size > 0) {
    const type = piece.blob.type || "audio/webm";
    form.set("file", piece.blob, `piece-${piece.seq}.${type.includes("mp4") ? "m4a" : "webm"}`);
  }
  return apiUpload<{ stored: boolean; final: boolean }>(`/calls/${callId}/chunks`, form);
}

export class CallRecorder {
  private recorder: MediaRecorder | null = null;
  private seq = 0;
  private startedAtMs = 0;
  // Pieces go up one at a time, in order: the backend joins them as one file.
  private queue: Promise<unknown> = Promise.resolve();
  private stopped = false;
  // Someone stopped recording (backend DECISIONS #68): nothing more goes up.
  private discarded = false;

  constructor(
    private callId: string,
    private upload: typeof uploadPiece = uploadPiece,
  ) {}

  /** Starts recording this stream. False when this browser can't record. */
  start(stream: MediaStream): boolean {
    const mimeType = recordingType();
    if (!mimeType) return false;
    try {
      this.recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITS_PER_SECOND });
    } catch {
      return false;
    }
    this.startedAtMs = Date.now();
    this.recorder.ondataavailable = (ev) => {
      const final = this.stopped;
      this.send(ev.data, final);
    };
    this.recorder.start(PIECE_MS);
    return true;
  }

  private send(blob: Blob | null, final: boolean) {
    if (this.discarded) return;
    if (!blob?.size && !final) return;
    const piece = { seq: this.seq++, startedAtMs: this.startedAtMs, final, blob };
    this.queue = this.queue.then(() => this.tryUpload(piece, UPLOAD_TRIES));
  }

  private async tryUpload(piece: Parameters<typeof uploadPiece>[1], tries: number): Promise<void> {
    for (let attempt = 1; attempt <= tries; attempt++) {
      try {
        await this.upload(this.callId, piece);
        return;
      } catch {
        if (attempt < tries) await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }

  /** Stops without sending anything more: the backend has already deleted
   *  this call's audio. */
  discard() {
    this.discarded = true;
    this.stopped = true;
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
  }

  /** Stops, sends the last piece marked final, and resolves once it's up. */
  stop(): Promise<void> {
    if (this.stopped) return this.queue.then(() => undefined);
    this.stopped = true;
    const rec = this.recorder;
    if (!rec || rec.state === "inactive") {
      this.send(null, true);
      return this.queue.then(() => undefined);
    }
    return new Promise<void>((resolve) => {
      rec.onstop = () => {
        this.queue.then(() => resolve(), () => resolve());
      };
      // The final dataavailable comes before stop, flagged final above.
      rec.stop();
    });
  }
}
