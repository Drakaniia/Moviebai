export type Direction = "up" | "down" | "left" | "right";

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type WindowWithAndroid = Window & { MoviebaiAndroid?: { isTv?: () => boolean } };

let androidTv: boolean | undefined;

/** True on Android TV / Google TV / Fire TV (leanback UI mode reported by MainActivity). */
export function isAndroidTv(): boolean {
  if (androidTv === undefined) {
    try {
      androidTv = typeof window !== "undefined" && Boolean((window as WindowWithAndroid).MoviebaiAndroid?.isTv?.());
    } catch {
      androidTv = false;
    }
  }
  return androidTv;
}

const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/**
 * Picks the candidate a D-pad press in `dir` should move to: it must lie past `from` in that
 * direction; nearest gap wins, with misalignment on the other axis weighted double.
 * Returns the candidate index, or -1 when nothing lies that way.
 */
export function pickNext(from: Box, candidates: Box[], dir: Direction): number {
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  const fromCenter = horizontal ? (from.left + from.right) / 2 : (from.top + from.bottom) / 2;
  let best = -1;
  let bestScore = Infinity;
  candidates.forEach((c, i) => {
    const center = horizontal ? (c.left + c.right) / 2 : (c.top + c.bottom) / 2;
    if ((center - fromCenter) * sign <= 0) return;
    const gap = Math.max(
      0,
      horizontal
        ? sign > 0 ? c.left - from.right : from.left - c.right
        : sign > 0 ? c.top - from.bottom : from.top - c.bottom,
    );
    // Overlap on the cross axis counts as perfectly aligned.
    const cross = horizontal
      ? Math.max(0, c.top - from.bottom, from.top - c.bottom)
      : Math.max(0, c.left - from.right, from.left - c.right);
    const score = gap + cross * 2;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, video[tabindex], [tabindex]:not([tabindex="-1"])';

function isTextField(el: Element): boolean {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLInputElement && !["button", "checkbox", "radio", "submit", "reset"].includes(el.type);
}

function focusables(): HTMLElement[] {
  // Open overlays keep D-pad focus inside them (mark non-dialog panels with data-focus-trap).
  const scope =
    document.querySelector<HTMLElement>('dialog[open], [aria-modal="true"], [data-focus-trap]') ?? document.body;
  return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    if (el.closest("[inert], [aria-hidden='true']")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  });
}

function moveFocus(dir: Direction): boolean {
  const all = focusables();
  const active = document.activeElement as HTMLElement | null;
  const current = active && active !== document.body && all.includes(active) ? active : null;
  let next: HTMLElement | undefined;
  if (current) {
    const others = all.filter((el) => el !== current && !current.contains(el));
    next = others[pickNext(current.getBoundingClientRect(), others.map((el) => el.getBoundingClientRect()), dir)];
  } else {
    // Nothing focused yet: start on the first control visible on screen.
    next = all.find((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    });
  }
  if (!next) return false;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  return true;
}

/** Arrow-key / D-pad spatial navigation for the whole document. Returns the uninstaller. */
export function installSpatialNav(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const active = document.activeElement;
    const typing = active ? isTextField(active) : false;
    if (e.key === "Backspace" && !typing) {
      e.preventDefault();
      history.back();
      return;
    }
    const dir = KEY_DIRECTIONS[e.key];
    if (!dir) return;
    // Let text fields keep left/right for the caret and selects keep their own arrows.
    if (active instanceof HTMLSelectElement || (typing && (dir === "left" || dir === "right"))) return;
    if (active instanceof HTMLInputElement && active.type === "range" && (dir === "left" || dir === "right")) return;
    if (moveFocus(dir)) e.preventDefault();
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}

const SEEK_STEP = 10;
const FAST_SEEK_STEP = 30;

/**
 * Svelte action for remote-control playback: with the video focused, left/right seek and
 * OK/Enter toggles play; media keys work anywhere while the player is mounted.
 */
export function remoteKeys(video: HTMLVideoElement, focusOnMount = false) {
  video.tabIndex = 0;
  if (focusOnMount) video.focus({ preventScroll: true });

  const seek = (delta: number) => {
    const end = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.max(0, Math.min(end, video.currentTime + delta));
  };
  const toggle = () => (video.paused ? void video.play().catch(() => {}) : video.pause());

  const onMediaKey = (e: KeyboardEvent) => {
    const actions: Record<string, () => void> = {
      MediaPlayPause: toggle,
      MediaPlay: () => void video.play().catch(() => {}),
      MediaPause: () => video.pause(),
      MediaStop: () => video.pause(),
      MediaFastForward: () => seek(FAST_SEEK_STEP),
      MediaRewind: () => seek(-FAST_SEEK_STEP),
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  };
  const onVideoKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowLeft") seek(-SEEK_STEP);
    else if (e.key === "ArrowRight") seek(SEEK_STEP);
    else if (e.key === "Enter" || e.key === " ") toggle();
    else return;
    // Also stops native video key handling and spatial nav from acting twice.
    e.preventDefault();
    e.stopPropagation();
  };

  window.addEventListener("keydown", onMediaKey);
  video.addEventListener("keydown", onVideoKey);
  return {
    destroy() {
      window.removeEventListener("keydown", onMediaKey);
      video.removeEventListener("keydown", onVideoKey);
    },
  };
}
