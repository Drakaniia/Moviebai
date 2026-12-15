import type { DownloadItem } from "#lib/downloads.svelte";
import {
  prioritizeDefaultServer,
  rankStreamsByHealth,
  resolveAllStreams,
} from "#lib/providers";
import type { Episode, MediaDetail, SourceProvider, StreamSource } from "#lib/types";

export function buildDownloadItem(
  detail: MediaDetail | null,
  mediaId: number,
  selectedSeason: number,
  selectedEpisode: number,
  episodes: Episode[],
  currentEpisodeIndex: number,
): DownloadItem | undefined {
  if (!detail || detail.id !== mediaId) return undefined;
  if (detail.mediaType === "movie") {
    const year = detail.releaseDate?.slice(0, 4);
    return {
      key: `movie-${detail.id}`,
      title: detail.title,
      fileName: year ? `${detail.title} (${year})` : detail.title,
      mediaType: "movie",
      tmdbId: detail.id,
      durationSeconds: detail.runtime ? detail.runtime * 60 : undefined,
    };
  }
  const code = `S${String(selectedSeason).padStart(2, "0")}E${String(selectedEpisode).padStart(2, "0")}`;
  const name = episodes[currentEpisodeIndex]?.name;
  const runtime = episodes[currentEpisodeIndex]?.runtime ?? detail.runtime;
  return {
    key: `tv-${detail.id}-s${selectedSeason}e${selectedEpisode}`,
    title: `${detail.title} ${code}`,
    fileName: name ? `${detail.title} ${code} - ${name}` : `${detail.title} ${code}`,
    mediaType: "tv",
    tmdbId: detail.id,
    season: selectedSeason,
    episode: selectedEpisode,
    durationSeconds: runtime ? runtime * 60 : undefined,
  };
}

export async function loadOrderedStreams(opts: {
  detail: MediaDetail;
  season: number;
  episode: number;
  providers: SourceProvider[];
  useProxy: boolean;
  defaultServerId: string;
  party: boolean;
}): Promise<{ streams: StreamSource[]; errors: Array<{ provider: string; message: string }> }> {
  const { detail: d, season, episode, providers, useProxy, defaultServerId, party } = opts;
  const res = await resolveAllStreams(
    providers,
    {
      tmdbId: d.id,
      imdbId: d.imdbId,
      mediaType: d.mediaType,
      title: d.title,
      season: d.mediaType === "tv" ? season : undefined,
      episode: d.mediaType === "tv" ? episode : undefined,
    },
    useProxy,
    d.demoStreams ?? [],
  );
  const ranked = await rankStreamsByHealth(res.streams, useProxy, undefined, d.title);
  const preferred = prioritizeDefaultServer(ranked, defaultServerId);
  const streams = party
    ? [...preferred.filter((s) => s.kind !== "embed"), ...preferred.filter((s) => s.kind === "embed")]
    : preferred;
  return { streams, errors: res.errors };
}
