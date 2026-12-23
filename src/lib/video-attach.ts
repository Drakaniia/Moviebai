import Hls from "hls.js";
import { isAdUrl } from "#lib/adblock";
import { pickPreferredVariant } from "#lib/download-stats";
import { createMoviebaiHlsLoader } from "#lib/hls-loader";
import { isTauriRuntime } from "#lib/proxy";
import type { PlaybackQualityPref, StreamSource } from "#lib/types";

export interface HlsLevelInfo {
  index: number;
  label: string;
}

export interface AttachVideoCallbacks {
  onLevels: (levels: HlsLevelInfo[]) => void;
  onError: (message: string) => void;
}

export interface AttachedVideo {
  hls: Hls | null;
  destroy: () => void;
}

export function attachVideoSource(
  el: HTMLVideoElement,
  src: StreamSource,
  opts: {
    initialPosition: number;
    useProxy: boolean;
    adblock: boolean;
    quality?: PlaybackQualityPref;
    tvMode?: boolean;
  },
  cb: AttachVideoCallbacks,
): AttachedVideo {
  const seekToInitial = () => {
    if (opts.initialPosition > 5 && el.duration && opts.initialPosition < el.duration - 10) {
      el.currentTime = opts.initialPosition;
    }
  };

  if (src.kind === "hls") {
    const needsProxy =
      isTauriRuntime() &&
      (opts.useProxy || Boolean(src.headers && Object.keys(src.headers).length > 0));

    if (Hls.isSupported()) {
      const config: Partial<Hls["config"]> = {
        enableWorker: true,
        lowLatencyMode: false,
        ...(opts.tvMode
          ? {
              maxBufferLength: 20,
              maxMaxBufferLength: 40,
              backBufferLength: 10,
              capLevelToPlayerSize: true,
            }
          : {}),
      };
      if (needsProxy || opts.adblock) {
        config.loader = createMoviebaiHlsLoader({
          useProxy: needsProxy,
          customHeaders: src.headers,
          adblockEnabled: opts.adblock,
        }) as unknown as typeof Hls.DefaultConfig.loader;
      }
      const hls = new Hls(config);
      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        cb.onLevels(
          data.levels.map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
          })),
        );
        if (opts.quality && opts.quality !== "auto") {
          // Levels are bitrate-ascending, so capping at the picked index keeps adaptive switching below it.
          const variants = data.levels.map((lvl, index) => ({ index, height: lvl.height, bandwidth: lvl.bitrate }));
          hls.autoLevelCapping = pickPreferredVariant(variants, opts.quality).index;
        }
        seekToInitial();
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          cb.onError(`Stream load failed (${data.details}). Try another server or toggle Rust Proxy in Settings.`);
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          cb.onError(`Playback error (${data.details}).`);
        }
      });
      hls.loadSource(src.url);
      hls.attachMedia(el);
      return { hls, destroy: () => hls.destroy() };
    }

    if (el.canPlayType("application/vnd.apple.mpegurl")) {
      if (opts.adblock && isAdUrl(src.url)) {
        cb.onError("Blocked ad stream URL. Try another server.");
        return { hls: null, destroy: () => {} };
      }
      el.src = src.url;
      el.addEventListener("loadedmetadata", seekToInitial, { once: true });
      return { hls: null, destroy: () => el.removeEventListener("loadedmetadata", seekToInitial) };
    }

    cb.onError("HLS playback is not supported in this browser engine.");
    return { hls: null, destroy: () => {} };
  }

  if (opts.adblock && isAdUrl(src.url)) {
    cb.onError("Blocked ad stream URL. Try another server.");
    return { hls: null, destroy: () => {} };
  }
  el.src = src.url;
  el.addEventListener("loadedmetadata", seekToInitial, { once: true });
  return { hls: null, destroy: () => el.removeEventListener("loadedmetadata", seekToInitial) };
}
