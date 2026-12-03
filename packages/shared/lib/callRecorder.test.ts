import { describe, expect, it } from "vitest";
import { recordingType } from "./callRecorder";

describe("recordingType", () => {
  it("prefers Opus in WebM, falls back to MP4 for Safari, and says when it can't record", () => {
    const g = globalThis as { MediaRecorder?: unknown };
    const had = g.MediaRecorder;
    g.MediaRecorder = class {};
    try {
      expect(recordingType(() => true)).toBe("audio/webm;codecs=opus");
      expect(recordingType((t) => t === "audio/mp4")).toBe("audio/mp4");
      expect(recordingType(() => false)).toBeNull();
    } finally {
      g.MediaRecorder = had;
    }
    expect(recordingType(() => true)).toBe(had === undefined ? null : "audio/webm;codecs=opus");
  });
});

import { CallRecorder } from "./callRecorder";

class FakeRecorder {
  static last: FakeRecorder | null = null;
  static isTypeSupported = () => true;
  state = "inactive";
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  timeslice = 0;
  constructor(public stream: unknown, public opts: { mimeType: string }) {
    FakeRecorder.last = this;
  }
  start(timeslice: number) {
    this.state = "recording";
    this.timeslice = timeslice;
  }
  emit(text: string) {
    this.ondataavailable?.({ data: new Blob([text], { type: "audio/webm" }) });
  }
  stop() {
    this.state = "inactive";
    this.emit("last");
    this.onstop?.();
  }
}

describe("CallRecorder", () => {
  it("uploads its pieces in order, the last one marked final, retrying a failed one", async () => {
    const g = globalThis as { MediaRecorder?: unknown };
    const had = g.MediaRecorder;
    g.MediaRecorder = FakeRecorder;
    try {
      const sent: { seq: number; final: boolean; text: string; started: number }[] = [];
      let failOnce = true;
      const upload = async (_id: string, p: { seq: number; startedAtMs: number; final: boolean; blob: Blob | null }) => {
        if (p.seq === 1 && failOnce) {
          failOnce = false;
          throw new Error("network");
        }
        sent.push({ seq: p.seq, final: p.final, text: p.blob ? await p.blob.text() : "", started: p.startedAtMs });
        return { stored: true, final: p.final };
      };
      const rec = new CallRecorder("k1", upload);
      expect(rec.start({} as MediaStream)).toBe(true);
      expect(FakeRecorder.last?.timeslice).toBe(30_000);
      FakeRecorder.last!.emit("one");
      FakeRecorder.last!.emit("two");
      await rec.stop();
      expect(sent.map((p) => [p.seq, p.text, p.final])).toEqual([
        [0, "one", false],
        [1, "two", false],
        [2, "last", true],
      ]);
      expect(new Set(sent.map((p) => p.started)).size).toBe(1);
    } finally {
      g.MediaRecorder = had;
    }
  }, 10_000);

  it("still says its side is done when it can't record", async () => {
    const sent: boolean[] = [];
    const rec = new CallRecorder("k1", async (_id, p) => {
      sent.push(p.final);
      return { stored: false, final: p.final };
    });
    expect(rec.start({} as MediaStream)).toBe(false);
    await rec.stop();
    expect(sent).toEqual([true]);
  });
});
