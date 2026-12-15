export class HeroTrailerController {
  muted = $state(false);
  loaded = $state(false);
  iframe = $state<HTMLIFrameElement | null>(null);

  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private fadeRaf: number | null = null;
  private currentVolume = 0;

  private cancelFade() {
    if (this.fadeRaf !== null) {
      cancelAnimationFrame(this.fadeRaf);
      this.fadeRaf = null;
    }
  }

  reset() {
    this.cancelFade();
    this.currentVolume = 0;
    if (this.revealTimer) {
      clearTimeout(this.revealTimer);
      this.revealTimer = null;
    }
    this.loaded = false;
  }

  private postCommand(
    func: "mute" | "unMute" | "playVideo" | "seekTo" | "setVolume",
    args: unknown[] = [],
  ) {
    this.iframe?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*",
    );
  }

  private fadeVolume(to: number, durationMs: number, onDone?: () => void) {
    this.cancelFade();
    const from = this.currentVolume;
    if (durationMs <= 0 || from === to) {
      this.currentVolume = to;
      this.postCommand("setVolume", [Math.round(to)]);
      onDone?.();
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      this.currentVolume = from + (to - from) * t;
      this.postCommand("setVolume", [Math.round(this.currentVolume)]);
      if (t < 1) {
        this.fadeRaf = requestAnimationFrame(tick);
      } else {
        this.fadeRaf = null;
        onDone?.();
      }
    };
    this.fadeRaf = requestAnimationFrame(tick);
  }

  handleLoad = () => {
    this.iframe?.contentWindow?.postMessage(JSON.stringify({ event: "listening" }), "*");
    this.currentVolume = 0;
    this.postCommand("setVolume", [0]);
  };

  toggleMute = () => {
    this.muted = !this.muted;
    if (!this.muted) {
      this.postCommand("setVolume", [Math.round(this.currentVolume)]);
      this.postCommand("unMute");
      this.fadeVolume(100, 350);
    } else {
      this.fadeVolume(0, 250, () => {
        if (this.muted) this.postCommand("mute");
      });
    }
  };

  listen(): () => void {
    const onMessage = (event: MessageEvent) => {
      if (!this.iframe || event.source !== this.iframe.contentWindow) return;
      if (typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as {
          event?: string;
          info?: number | { playerState?: number };
        };
        const state =
          typeof msg.info === "number"
            ? msg.info
            : typeof msg.info?.playerState === "number"
              ? msg.info.playerState
              : null;
        if (state === 1) {
          if (!this.loaded && !this.revealTimer) {
            this.revealTimer = setTimeout(() => {
              this.revealTimer = null;
              this.loaded = true;
              if (!this.muted) {
                this.postCommand("setVolume", [0]);
                this.postCommand("unMute");
                this.fadeVolume(100, 600);
              }
            }, 2000);
          }
        } else if (state === 2 || state === 3) {
          this.reset();
        } else if (state === 0) {
          this.postCommand("seekTo", [0, true]);
          this.postCommand("playVideo");
        }
      } catch {}
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      this.cancelFade();
      if (this.revealTimer) clearTimeout(this.revealTimer);
    };
  }
}
