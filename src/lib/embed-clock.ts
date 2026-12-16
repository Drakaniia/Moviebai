/** Longest stretch (seconds) the clock extrapolates past an embed's last progress report. */
const MAX_REPORT_GAP = 15;

export interface ClockSnapshot {
  time: number;
  /** The embed reports its own playback time via postMessage. */
  synced: boolean;
  running: boolean;
}

/**
 * Estimates a cross-origin embed's playback position for the subtitle overlay from the
 * progress events it posts; silent embeds never start the clock.
 * Timestamps are milliseconds (performance.now()).
 */
export class EmbedClock {
  private synced = false;
  private running = false;
  private position = 0;
  private at = 0;
  private gap = 1;

  reset() {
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
    if (this.running) ahead = Math.min(elapsed, this.gap * 1.5 + 0.5);
    return Math.max(0, this.position + ahead);
  }

  snapshot(at: number): ClockSnapshot {
    return { time: this.now(at), synced: this.synced, running: this.running };
  }
}
