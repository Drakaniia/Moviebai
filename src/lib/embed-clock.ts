/** Longest stretch (seconds) the clock extrapolates past an embed's last progress report. */
const MAX_REPORT_GAP = 15;

export interface ClockSnapshot {
  time: number;
  offset: number;
  /** The embed reports its own playback time via postMessage. */
  synced: boolean;
  running: boolean;
}

/**
 * Estimates a cross-origin embed's playback position for the subtitle overlay. Embeds that
 * post progress events drive it; for silent embeds the user runs it as a manual clock.
 * Timestamps are milliseconds (performance.now()).
 */
export class EmbedClock {
  private offset = 0;
  private synced = false;
  private running = false;
  private position = 0;
  private at = 0;
  private gap = 1;

  reset() {
    this.offset = 0;
    this.synced = false;
    this.running = false;
    this.position = 0;
    this.at = 0;
    this.gap = 1;
  }

  /** Records an embed progress report. */
  observe(position: number, at: number) {
    if (this.synced) {
      const elapsed = (at - this.at) / 1000;
      const advanced = position - this.position;
      // Playing when time moved forward about as much as the wall clock did; a seek or pause is not.
      this.running = advanced > 0 && advanced <= elapsed + 2;
      if (elapsed > 0) this.gap = Math.min(elapsed, MAX_REPORT_GAP);
    } else {
      this.synced = true;
      this.running = false;
    }
    this.position = position;
    this.at = at;
  }

  now(at: number): number {
    const elapsed = Math.max(0, (at - this.at) / 1000);
    let ahead = 0;
    if (this.running) ahead = this.synced ? Math.min(elapsed, this.gap * 1.5 + 0.5) : elapsed;
    return Math.max(0, this.position + ahead + this.offset);
  }

  snapshot(at: number): ClockSnapshot {
    return { time: this.now(at), offset: this.offset, synced: this.synced, running: this.running };
  }

  /** Starts or pauses the manual clock; ignored once the embed reports its own time. */
  toggleManual(at: number) {
    if (this.synced) return;
    this.position = this.now(at) - this.offset;
    this.at = at;
    this.running = !this.running;
  }

  nudge(seconds: number) {
    this.offset = Math.round((this.offset + seconds) * 10) / 10;
  }
}
