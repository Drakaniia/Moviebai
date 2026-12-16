import { isAndroidTv } from "./tv.ts";

interface AndroidFullscreenBridge {
  setImmersive?: (enabled: boolean) => void;
}

type WindowWithAndroid = Window & {
  MoviebaiAndroid?: AndroidFullscreenBridge;
};

export function isMobilePhoneDevice(
  userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "",
  coarsePointer = typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(pointer: coarse)").matches),
  shortSide = typeof window !== "undefined"
    ? Math.min(
        window.screen?.width ?? window.innerWidth,
        window.screen?.height ?? window.innerHeight,
      )
    : 1024,
): boolean {
  if (/android|iphone|ipod/i.test(userAgent)) return true;
  return coarsePointer && shortSide <= 640;
}

export function isLandscapeOrientation(): boolean {
  if (typeof window === "undefined") return false;
  const orientationType = window.screen?.orientation?.type;
  if (orientationType) {
    return orientationType.startsWith("landscape");
  }
  return (
    window.matchMedia?.("(orientation: landscape)").matches ??
    window.innerWidth > window.innerHeight
  );
}

const EXIT_EVENT = "moviebai:exit-fullscreen";

/** `tv`: TV mode fills the screen as soon as playback starts, in any orientation. */
export function landscapeFullscreen(node: HTMLElement, opts: { active: boolean; tv: boolean }) {
  let enabled = opts.active;
  let tv = opts.tv;
  let delayedTimer: ReturnType<typeof setTimeout> | undefined;

  const setImmersive = (on: boolean) => {
    try {
      (window as WindowWithAndroid).MoviebaiAndroid?.setImmersive?.(on);
    } catch {}
  };

  const apply = () => {
    // Android TV reports an Android UA but is never a phone, so only TV mode fills its screen.
    const phoneLandscape = !isAndroidTv() && isMobilePhoneDevice() && isLandscapeOrientation();
    const shouldFullscreen = enabled && (tv || phoneLandscape);
    node.classList.toggle("is-landscape-fs", shouldFullscreen);
    document.body.classList.toggle("is-video-fullscreen", shouldFullscreen);
    // Immersive also arms Android Back to leave fullscreen (MainActivity.fullscreenBackCallback).
    setImmersive(shouldFullscreen);

    // TV windows are already fullscreen; element fullscreen would only hide the toolbar for good.
    if (shouldFullscreen && !tv) {
      if (!document.fullscreenElement && typeof node.requestFullscreen === "function") {
        node.requestFullscreen().catch(() => {});
      }
    } else if (document.fullscreenElement === node && typeof document.exitFullscreen === "function") {
      document.exitFullscreen().catch(() => {});
    }
  };

  // TV mode: Escape (desktop) or Android Back (MainActivity dispatches EXIT_EVENT) leaves the stage
  // until the next source, so episodes and the toolbar are reachable.
  const exitTv = () => {
    if (!tv || !node.classList.contains("is-landscape-fs")) return;
    enabled = false;
    apply();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") exitTv();
  };

  const scheduleApply = () => {
    apply();
    clearTimeout(delayedTimer);
    delayedTimer = setTimeout(apply, 120);
  };

  const mediaQuery = window.matchMedia?.("(orientation: landscape)");
  const screenOrientation = window.screen?.orientation;

  mediaQuery?.addEventListener("change", apply);
  screenOrientation?.addEventListener("change", scheduleApply);
  window.addEventListener("orientationchange", scheduleApply);
  window.addEventListener("resize", apply);
  window.addEventListener("keydown", onKey);
  window.addEventListener(EXIT_EVENT, exitTv);

  apply();

  return {
    update(next: { active: boolean; tv: boolean }) {
      enabled = next.active;
      tv = next.tv;
      apply();
    },
    destroy() {
      clearTimeout(delayedTimer);
      mediaQuery?.removeEventListener("change", apply);
      screenOrientation?.removeEventListener("change", scheduleApply);
      window.removeEventListener("orientationchange", scheduleApply);
      window.removeEventListener("resize", apply);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(EXIT_EVENT, exitTv);
      node.classList.remove("is-landscape-fs");
      document.body.classList.remove("is-video-fullscreen");
      setImmersive(false);
      if (document.fullscreenElement === node && typeof document.exitFullscreen === "function") {
        document.exitFullscreen().catch(() => {});
      }
    },
  };
}
