import { probeUrl, proxyFetchText, type ProbeResult } from "./proxy.ts";
import type {
  SourceProvider,
  StreamKind,
  StreamResolveContext,
  StreamSource,
  SubtitleTrack,
} from "./types.ts";

export function isHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function detectStreamKind(url: string, explicit?: StreamKind): StreamKind {
  if (explicit) return explicit;
  const lower = url.toLowerCase().split("?")[0];
  if (lower.endsWith(".m3u8") || lower.includes("/hls/") || lower.includes("master.m3u8")) {
    return "hls";
  }
  if (
    lower.endsWith(".mp4") ||
    lower.endsWith(".webm") ||
    lower.endsWith(".m4v") ||
    lower.endsWith(".ogg") ||
    lower.includes("/stream")
  ) {
    return "mp4";
  }
  return "embed";
}

export function expandEmbedTemplate(
  template: string,
  ctx: StreamResolveContext,
): string | null {
  if (template.includes("{imdbId}") && !ctx.imdbId) return null;
  const season = String(ctx.season ?? 1);
  const episode = String(ctx.episode ?? 1);
  const replaced = template
    .replaceAll("{tmdbId}", encodeURIComponent(String(ctx.tmdbId)))
    .replaceAll("{imdbId}", encodeURIComponent(ctx.imdbId ?? ""))
    .replaceAll("{type}", encodeURIComponent(ctx.mediaType))
    .replaceAll("{stremioType}", ctx.mediaType === "tv" ? "series" : "movie")
    .replaceAll("{season}", encodeURIComponent(season))
    .replaceAll("{episode}", encodeURIComponent(episode))
    .replaceAll("{seasonPadded}", season.padStart(2, "0"))
    .replaceAll("{episodePadded}", episode.padStart(2, "0"))
    .replaceAll("{title}", encodeURIComponent(ctx.title));

  return isHttpUrl(replaced) ? replaced : null;
}

interface StremioStreamItem {
  name?: string;
  title?: string;
  description?: string;
  url?: string;
  behaviorHints?: {
    proxyHeaders?: {
      request?: Record<string, string>;
    };
  };
  subtitles?: Array<{ id?: string; url?: string; lang?: string }>;
}

export function parseStremioStreams(
  payload: unknown,
  providerName: string,
  providerId?: string,
): StreamSource[] {
  if (!payload || typeof payload !== "object") return [];
  const streams = (payload as { streams?: unknown }).streams;
  if (!Array.isArray(streams)) return [];

  const results: StreamSource[] = [];
  streams.forEach((raw, idx) => {
    const item = raw as StremioStreamItem;
    if (!item?.url || !isHttpUrl(item.url)) return;

    const labelParts = [item.name, item.title || item.description]
      .filter(Boolean)
      .map((s) => String(s).replace(/\s+/g, " ").trim());
    const label = labelParts.join(" · ") || `${providerName} #${idx + 1}`;
    const qualityMatch = label.match(/\b(2160p|4K|1080p|720p|480p|HDR)\b/i);

    const subtitles: SubtitleTrack[] = Array.isArray(item.subtitles)
      ? item.subtitles
          .filter((s) => s?.url && isHttpUrl(s.url))
          .map((s, sIdx) => ({
            label: s.lang?.toUpperCase() || `Sub ${sIdx + 1}`,
            lang: s.lang || "und",
            url: s.url!,
          }))
      : [];

    results.push({
      id: `${providerId ?? providerName}-stremio-${idx}`,
      label: label.slice(0, 80),
      provider: providerName,
      providerId,
      url: item.url,
      kind: detectStreamKind(item.url),
      quality: qualityMatch ? qualityMatch[1].toUpperCase() : undefined,
      headers: item.behaviorHints?.proxyHeaders?.request,
      subtitles,
    });
  });

  return results;
}

async function resolveStremioProvider(
  provider: SourceProvider,
  ctx: StreamResolveContext,
  useRustProxy: boolean,
): Promise<StreamSource[]> {
  const baseUrl = provider.url.replace(/\/manifest\.json\/?$/i, "").replace(/\/+$/, "");
  const stremioType = ctx.mediaType === "tv" ? "series" : "movie";
  const baseId = ctx.imdbId || `tmdb:${ctx.tmdbId}`;
  const itemId =
    ctx.mediaType === "tv"
      ? `${baseId}:${ctx.season ?? 1}:${ctx.episode ?? 1}`
      : baseId;
  const endpoint = `${baseUrl}/stream/${stremioType}/${encodeURIComponent(itemId)}.json`;
  const text = await proxyFetchText(endpoint, provider.headers, useRustProxy);
  return parseStremioStreams(JSON.parse(text), provider.name, provider.id);
}

async function resolveJellyfinProvider(
  provider: SourceProvider,
  ctx: StreamResolveContext,
  useRustProxy: boolean,
): Promise<StreamSource[]> {
  const baseUrl = provider.url.replace(/\/+$/, "");
  if (!isHttpUrl(baseUrl) || !provider.apiKey) return [];

  const itemType = ctx.mediaType === "tv" ? "Series" : "Movie";
  const headers: Record<string, string> = {
    "X-Emby-Token": provider.apiKey,
    Accept: "application/json",
    ...provider.headers,
  };

  const searchUrl = `${baseUrl}/Items?AnyProviderIdEquals=${encodeURIComponent(
    `tmdb.${ctx.tmdbId}`,
  )}&IncludeItemTypes=${itemType}&Recursive=true&Fields=MediaSources`;
  const data = JSON.parse(await proxyFetchText(searchUrl, headers, useRustProxy)) as {
    Items?: Array<{ Id: string; Name: string }>;
  };
  let targetId = data.Items?.[0]?.Id;
  if (!targetId) return [];

  if (ctx.mediaType === "tv") {
    const epUrl = `${baseUrl}/Shows/${encodeURIComponent(targetId)}/Episodes?Season=${
      ctx.season ?? 1
    }&Fields=MediaSources`;
    const epData = JSON.parse(await proxyFetchText(epUrl, headers, useRustProxy)) as {
      Items?: Array<{ Id: string; IndexNumber?: number }>;
    };
    const match = epData.Items?.find((ep) => ep.IndexNumber === (ctx.episode ?? 1));
    if (!match) return [];
    targetId = match.Id;
  }

  const keyParam = encodeURIComponent(provider.apiKey);
  return [
    {
      id: `${provider.id}-jf-hls`,
      label: `${provider.name} · HLS`,
      provider: provider.name,
      providerId: provider.id,
      url: `${baseUrl}/Videos/${encodeURIComponent(targetId)}/master.m3u8?api_key=${keyParam}`,
      kind: "hls",
      headers: provider.headers,
    },
    {
      id: `${provider.id}-jf-direct`,
      label: `${provider.name} · Direct`,
      provider: provider.name,
      providerId: provider.id,
      url: `${baseUrl}/Videos/${encodeURIComponent(targetId)}/stream?static=true&api_key=${keyParam}`,
      kind: "mp4",
      headers: provider.headers,
    },
  ];
}

async function resolveDirectJsonProvider(
  provider: SourceProvider,
  ctx: StreamResolveContext,
  useRustProxy: boolean,
): Promise<StreamSource[]> {
  if (!isHttpUrl(provider.url)) return [];
  const url = new URL(provider.url);
  url.searchParams.set("type", ctx.mediaType);
  url.searchParams.set("tmdbId", String(ctx.tmdbId));
  if (ctx.imdbId) url.searchParams.set("imdbId", ctx.imdbId);
  if (ctx.mediaType === "tv") {
    url.searchParams.set("season", String(ctx.season ?? 1));
    url.searchParams.set("episode", String(ctx.episode ?? 1));
  }

  const text = await proxyFetchText(url.toString(), provider.headers, useRustProxy);
  const parsed = JSON.parse(text) as {
    streams?: Array<{
      label?: string;
      name?: string;
      url?: string;
      kind?: StreamKind;
      quality?: string;
      headers?: Record<string, string>;
      subtitles?: SubtitleTrack[];
    }>;
  };

  if (!Array.isArray(parsed.streams)) return [];
  return parsed.streams
    .filter((s) => s.url && isHttpUrl(s.url))
    .map((s, idx) => ({
      id: `${provider.id}-json-${idx}`,
      label: s.label || s.name || `${provider.name} #${idx + 1}`,
      provider: provider.name,
      providerId: provider.id,
      url: s.url!,
      kind: detectStreamKind(s.url!, s.kind),
      quality: s.quality,
      headers: s.headers ?? provider.headers,
      subtitles: s.subtitles,
    }));
}

export async function resolveProviderStreams(
  provider: SourceProvider,
  ctx: StreamResolveContext,
  useRustProxy: boolean,
): Promise<StreamSource[]> {
  if (!provider.enabled) return [];

  if (provider.type === "embed-template") {
    const template =
      ctx.mediaType === "tv" && provider.tvUrl?.trim() ? provider.tvUrl.trim() : provider.url;
    const resolvedUrl = expandEmbedTemplate(template, ctx);
    if (!resolvedUrl) return [];
    return [
      {
        id: `${provider.id}-embed`,
        label: provider.name,
        provider: provider.name,
        providerId: provider.id,
        url: resolvedUrl,
        kind: detectStreamKind(resolvedUrl, "embed"),
        headers: provider.headers,
      },
    ];
  }

  if (provider.type === "stremio") {
    return resolveStremioProvider(provider, ctx, useRustProxy);
  }
  if (provider.type === "jellyfin") {
    return resolveJellyfinProvider(provider, ctx, useRustProxy);
  }
  return resolveDirectJsonProvider(provider, ctx, useRustProxy);
}

export interface ResolveStreamsResult {
  streams: StreamSource[];
  errors: Array<{ provider: string; message: string }>;
}

export async function resolveAllStreams(
  providers: SourceProvider[],
  ctx: StreamResolveContext,
  useRustProxy: boolean,
  builtInStreams: StreamSource[] = [],
): Promise<ResolveStreamsResult> {
  const active = providers.filter((p) => p.enabled);
  const settled = await Promise.allSettled(
    active.map((p) => resolveProviderStreams(p, ctx, useRustProxy)),
  );

  const streams: StreamSource[] = [...builtInStreams];
  const errors: Array<{ provider: string; message: string }> = [];

  settled.forEach((result, idx) => {
    const provider = active[idx];
    if (result.status === "fulfilled") {
      streams.push(...result.value);
    } else {
      errors.push({
        provider: provider.name,
        message: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  });

  return { streams, errors };
}

function healthTier(res: ProbeResult): number {
  if (res.ok && res.verified) return 0;
  if (res.ok && res.hasPlayer) return 1;
  if (res.ok) return 2;
  // 403/429 or bot-challenge pages often still play inside the real WebView iframe.
  if (res.challenged || res.status === 403 || res.status === 429) return 3;
  return 4;
}

export async function rankStreamsByHealth(
  streams: StreamSource[],
  useRustProxy: boolean,
  probeFn: (
    url: string,
    headers?: Record<string, string>,
    useRustProxy?: boolean,
    timeoutMs?: number,
    title?: string,
  ) => Promise<ProbeResult> = probeUrl,
  title?: string,
): Promise<StreamSource[]> {
  if (streams.length <= 1) return streams;

  const results = await Promise.all(
    streams.map((s) =>
      probeFn(s.url, s.headers, useRustProxy, undefined, title).catch<ProbeResult>(() => ({
        ok: false,
        status: 0,
        latencyMs: Number.MAX_SAFE_INTEGER,
      })),
    ),
  );

  return streams
    .map((stream, index) => ({
      stream,
      index,
      tier: healthTier(results[index]),
      latencyMs: results[index].latencyMs,
    }))
    .sort((a, b) => a.tier - b.tier || a.latencyMs - b.latencyMs || a.index - b.index)
    .map((entry) => ({ ...entry.stream, healthTier: entry.tier }));
}

export function pickNextHealthySource(
  sources: StreamSource[],
  failedIds: ReadonlySet<string>,
): StreamSource | null {
  const untried = sources.filter((s) => !failedIds.has(s.id));
  if (untried.length === 0) return null;
  return untried.slice().sort((a, b) => (a.healthTier ?? 2) - (b.healthTier ?? 2))[0] ?? null;
}

export function isStreamFromProvider(stream: StreamSource, providerId: string): boolean {
  return stream.providerId ? stream.providerId === providerId : stream.id.startsWith(`${providerId}-`);
}

export function prioritizeDefaultServer(
  streams: StreamSource[],
  defaultServerId?: string,
): StreamSource[] {
  const id = defaultServerId?.trim();
  if (!id) return streams;
  const preferred = streams.filter((s) => isStreamFromProvider(s, id));
  if (preferred.length === 0) return streams;
  return [...preferred, ...streams.filter((s) => !isStreamFromProvider(s, id))];
}

function embedPayload(data: unknown): Record<string, unknown> | null {
  let payload: unknown = data;
  if (typeof payload === "string") {
    if (payload.length > 16_384 || !payload.trim().startsWith("{")) return null;
    try {
      payload = JSON.parse(payload);
    } catch {
      return null;
    }
  }
  if (!payload || typeof payload !== "object") return null;
  return payload as Record<string, unknown>;
}

export function isEmbedFailure(data: unknown): boolean {
  const message = embedPayload(data);
  if (!message) return false;
  if (message.type === "EMBED_PLAYBACK_FAILED" || message.type === "STREAM_UNAVAILABLE") return true;
  if (message.type !== "PLAYER_EVENT" || !message.data || typeof message.data !== "object") return false;
  const event = message.data as Record<string, unknown>;
  return event.event === "error" && event.fatal !== false;
}

/** Parse progress payloads posted by VidFast / VidLink / Videasy embed iframes. */
export function parseEmbedProgress(data: unknown): { position: number; duration: number } | null {
  const obj = embedPayload(data);
  if (!obj) return null;
  const valid = (pos: unknown, dur: unknown) => {
    if (typeof pos !== "number" || typeof dur !== "number") return null;
    if (!Number.isFinite(pos) || !Number.isFinite(dur) || pos < 0 || dur <= 0 || pos > dur + 5) {
      return null;
    }
    return { position: pos, duration: dur };
  };

  if (obj.type === "PLAYER_EVENT" && obj.data && typeof obj.data === "object") {
    const d = obj.data as Record<string, unknown>;
    return valid(d.currentTime, d.duration);
  }
  if (obj.type === "MEDIA_DATA" && obj.data && typeof obj.data === "object") {
    const d = obj.data as Record<string, unknown>;
    const prog = d.progress as Record<string, unknown> | undefined;
    if (prog && typeof prog === "object") return valid(prog.watched, prog.duration);
  }
  return valid(obj.currentTime ?? obj.timestamp, obj.duration);
}
