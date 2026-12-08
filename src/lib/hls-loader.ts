import type {
  Loader,
  LoaderCallbacks,
  LoaderConfiguration,
  LoaderContext,
  LoaderStats,
} from "hls.js";
import { filterHlsPlaylist, isAdUrl } from "./adblock.ts";
import { proxyFetchBytes, proxyFetchText } from "./proxy.ts";

export interface HlsAdblockOptions {
  useProxy?: boolean;
  customHeaders?: Record<string, string>;
  adblockEnabled?: boolean;
  onAdBlocked?: (count: number) => void;
}

function createStats(start: number): LoaderStats {
  return {
    aborted: false,
    loaded: 0,
    retry: 0,
    total: 0,
    chunkCount: 0,
    bwEstimate: 0,
    loading: { start, first: 0, end: 0 },
    parsing: { start: 0, end: 0 },
    buffering: { start: 0, first: 0, end: 0 },
  };
}

/**
 * Creates an hls.js Loader that optionally routes requests through the Tauri Rust
 * HTTP proxy and filters ad-domain requests and SSAI ad segments from playlists.
 */
export function createMoviebaiHlsLoader(options: HlsAdblockOptions = {}) {
  const {
    useProxy = false,
    customHeaders,
    adblockEnabled = true,
    onAdBlocked,
  } = options;

  return class MoviebaiHlsLoader implements Loader<LoaderContext> {
    context: LoaderContext | null = null;
    stats: LoaderStats = createStats(performance.now());
    private aborted = false;
    private abortController: AbortController | null = null;

    destroy(): void {
      this.abort();
      this.context = null;
    }

    abort(): void {
      this.aborted = true;
      this.stats.aborted = true;
      this.abortController?.abort();
    }

    load(
      context: LoaderContext,
      _config: LoaderConfiguration,
      callbacks: LoaderCallbacks<LoaderContext>,
    ): void {
      this.context = context;
      this.aborted = false;
      this.abortController = new AbortController();
      const start = performance.now();
      this.stats = createStats(start);

      if (adblockEnabled && isAdUrl(context.url)) {
        onAdBlocked?.(1);
        callbacks.onError(
          { code: 0, text: "Blocked by built-in adblocker" },
          context,
          null,
          this.stats,
        );
        return;
      }

      const mergedHeaders: Record<string, string> = {
        ...customHeaders,
        ...context.headers,
      };
      if (
        typeof context.rangeStart === "number" &&
        typeof context.rangeEnd === "number"
      ) {
        mergedHeaders.Range = `bytes=${context.rangeStart}-${context.rangeEnd - 1}`;
      }

      const isBinary = context.responseType === "arraybuffer";
      const req: Promise<string | ArrayBuffer> = useProxy
        ? isBinary
          ? proxyFetchBytes(context.url, mergedHeaders, true)
          : proxyFetchText(context.url, mergedHeaders, true)
        : fetch(context.url, {
            headers: mergedHeaders,
            signal: this.abortController.signal,
          }).then(async (res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return isBinary ? res.arrayBuffer() : res.text();
          });

      req
        .then((rawData) => {
          if (this.aborted) {
            callbacks.onAbort?.(this.stats, context, null);
            return;
          }

          let data: string | ArrayBuffer = rawData;
          if (adblockEnabled && typeof rawData === "string") {
            const filtered = filterHlsPlaylist(rawData, context.url);
            if (filtered.blockedSegments > 0) {
              onAdBlocked?.(filtered.blockedSegments);
            }
            data = filtered.manifest;
          }

          const now = performance.now();
          const byteLen =
            data instanceof ArrayBuffer
              ? data.byteLength
              : new TextEncoder().encode(data).byteLength;
          this.stats.loaded = byteLen;
          this.stats.total = byteLen;
          this.stats.chunkCount = 1;
          this.stats.loading.first = now;
          this.stats.loading.end = now;

          callbacks.onSuccess(
            { url: context.url, data },
            this.stats,
            context,
            null,
          );
        })
        .catch((err) => {
          if (this.aborted) return;
          callbacks.onError(
            {
              code: 0,
              text: err instanceof Error ? err.message : String(err),
            },
            context,
            null,
            this.stats,
          );
        });
    }
  };
}
