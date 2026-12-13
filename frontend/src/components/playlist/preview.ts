// Transition preview (spec 5.2): the last 10 s of one track into the first 10 s of
// the next, with trims, fades, the gap and leveling gain applied.
export interface Segment {
  url: string;
  startSec: number;
  endSec: number;
  gainDb: number;
  fadeInSec: number;
  fadeOutSec: number;
}

const PREVIEW_SEC = 10;

export class TransitionPlayer {
  private ctx: AudioContext | null = null;
  private els: HTMLAudioElement[] = [];
  private timers: number[] = [];
  onState: (s: { playing: boolean; phase: "a" | "gap" | "b" | null }) => void = () => undefined;

  private audioCtx(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  private async element(seg: Segment, from: number, fadeIn: number, fadeOutAt: number | null, fadeOut: number): Promise<HTMLAudioElement> {
    const ctx = this.audioCtx();
    const el = new Audio();
    el.crossOrigin = "anonymous";
    el.src = seg.url;
    el.preload = "auto";
    const src = ctx.createMediaElementSource(el);
    const gain = ctx.createGain();
    src.connect(gain).connect(ctx.destination);
    await new Promise<void>((res, rej) => {
      el.addEventListener("loadedmetadata", () => res(), { once: true });
      el.addEventListener("error", () => rej(new Error("Could not load audio")), { once: true });
    });
    el.currentTime = from;
    const base = Math.pow(10, seg.gainDb / 20);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(fadeIn > 0 ? 0.0001 : base, now);
    if (fadeIn > 0) gain.gain.linearRampToValueAtTime(base, now + fadeIn);
    if (fadeOutAt !== null && fadeOut > 0) {
      gain.gain.setValueAtTime(base, now + fadeOutAt);
      gain.gain.linearRampToValueAtTime(0.0001, now + fadeOutAt + fadeOut);
    }
    this.els.push(el);
    return el;
  }

  async play(a: Segment, b: Segment, gapSec: number) {
    this.stop();
    await this.audioCtx().resume();
    const aFrom = Math.max(a.startSec, a.endSec - PREVIEW_SEC);
    const aLen = a.endSec - aFrom;
    const fadeOutStart = Math.max(0, aLen - a.fadeOutSec);
    const ea = await this.element(a, aFrom, 0, a.fadeOutSec > 0 ? fadeOutStart : null, Math.min(a.fadeOutSec, aLen));
    this.onState({ playing: true, phase: "a" });
    await ea.play();
    const startB = async () => {
      this.onState({ playing: true, phase: "b" });
      const bLen = Math.min(PREVIEW_SEC, b.endSec - b.startSec);
      const eb = await this.element(b, b.startSec, b.fadeInSec, null, 0);
      await eb.play();
      this.timers.push(window.setTimeout(() => this.stop(), bLen * 1000));
    };
    this.timers.push(
      window.setTimeout(() => {
        ea.pause();
        if (gapSec > 0) this.onState({ playing: true, phase: "gap" });
        this.timers.push(window.setTimeout(() => void startB().catch(() => this.stop()), gapSec * 1000));
      }, aLen * 1000),
    );
  }

  stop() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    this.els.forEach((e) => {
      e.pause();
      e.src = "";
    });
    this.els = [];
    this.onState({ playing: false, phase: null });
  }
}
