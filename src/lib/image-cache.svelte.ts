import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./proxy.ts";
import { tmdbImage, type TmdbImageSize } from "./tmdb-client.ts";

let cacheBase = $state<string | null>(null);
let initStarted = false;

/** Initializes the local Rust disk image cache URL once per app session. */
export function initImageCache(): void {
  if (initStarted || !isTauriRuntime()) return;
  initStarted = true;
  invoke<string>("image_cache_base")
    .then((base) => {
      if (base && base.startsWith("http://127.0.0.1:")) cacheBase = base;
    })
    .catch(() => {
      initStarted = false;
    });
}

export function cachedImageUrl(url: string | null, maxWidth: number, quality = 72): string | null {
  if (!url) return null;
  if (!cacheBase || !/^https?:\/\//i.test(url)) return url;
  return `${cacheBase}?url=${encodeURIComponent(url)}&w=${maxWidth}&q=${quality}`;
}

export function mediaImageUrl(
  path: string | null | undefined,
  normalSize: TmdbImageSize,
  tvSize: TmdbImageSize,
  tvMode: boolean,
  tvCacheWidth: number,
): string | null {
  const raw = tmdbImage(path, tvMode ? tvSize : normalSize);
  return tvMode ? cachedImageUrl(raw, tvCacheWidth, 72) : raw;
}
