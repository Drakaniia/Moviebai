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

export function landscapeFullscreen(node: HTMLElement, active = true) {
  let enabled = active;
  let delayedTimer: ReturnType<typeof setTimeout> | undefined;

  const setImmersive = (on: boolean) => {
    try {
      (window as WindowWithAndroid).MoviebaiAndroid?.setImmersive?.(on);
    } catch {}
  };

  const apply = () => {
    // Android TV reports an Android UA but is never a phone; keep its toolbar reachable by D-pad.
    const shouldFullscreen = enabled && !isAndroidTv() && isMobilePhoneDevice() && isLandscapeOrientation();
    node.classList.toggle("is-landscape-fs", shouldFullscreen);
    document.body.classList.toggle("is-video-fullscreen", shouldFullscreen);
    setImmersive(shouldFullscreen);

    if (shouldFullscreen) {
      if (!document.fullscreenElement && typeof node.requestFullscreen === "function") {
        node.requestFullscreen().catch(() => {});
      }
    } else if (document.fullscreenElement === node && typeof document.exitFullscreen === "function") {
      document.exitFullscreen().catch(() => {});
    }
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

  apply();

  return {
    update(nextActive = true) {
      enabled = nextActive;
      apply();
    },
    destroy() {
      clearTimeout(delayedTimer);
      mediaQuery?.removeEventListener("change", apply);
      screenOrientation?.removeEventListener("change", scheduleApply);
      window.removeEventListener("orientationchange", scheduleApply);
      window.removeEventListener("resize", apply);
      node.classList.remove("is-landscape-fs");
      document.body.classList.remove("is-video-fullscreen");
      setImmersive(false);
      if (document.fullscreenElement === node && typeof document.exitFullscreen === "function") {
        document.exitFullscreen().catch(() => {});
      }
    },
  };
}
