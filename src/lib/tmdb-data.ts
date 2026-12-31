import type { Genre, MediaDetail } from "./types.ts";

export const COMMON_GENRES: Genre[] = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 18, name: "Drama" },
  { id: 14, name: "Fantasy" },
  { id: 27, name: "Horror" },
  { id: 9648, name: "Mystery" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Sci-Fi" },
  { id: 53, name: "Thriller" },
];

export const LANGUAGE_OPTIONS = [
  { code: "en", name: "English" },
  { code: "ko", name: "Korean" },
  { code: "ja", name: "Japanese" },
  { code: "tl", name: "Filipino" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "zh", name: "Chinese" },
  { code: "hi", name: "Hindi" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "th", name: "Thai" },
] as const;

export const MOVIE_CERTIFICATIONS = ["G", "PG", "PG-13", "R", "NC-17"] as const;

export const MIN_RATING_OPTIONS = [6, 7, 8, 9] as const;

const EXTRA_GENRE_NAMES: Record<number, string> = {
  10751: "Family",
  10752: "War",
  10759: "Action & Adventure",
  10762: "Kids",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
  10768: "War & Politics",
  99: "Documentary",
  36: "History",
  10402: "Music",
  37: "Western",
};

const GENRE_LOOKUP = new Map<number, string>([
  ...COMMON_GENRES.map((g) => [g.id, g.name] as const),
  ...Object.entries(EXTRA_GENRE_NAMES).map(([id, name]) => [Number(id), name] as const),
]);

export function genreNames(ids: number[], limit = 3): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const name = GENRE_LOOKUP.get(id);
    if (name && !out.includes(name)) out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

export const DEMO_DETAILS: MediaDetail[] = [
  {
    id: 10001,
    mediaType: "movie",
    title: "Tears of Steel",
    tagline: "Science fiction open movie by Blender Foundation.",
    overview:
      "In an apocalyptic Amsterdam, a group of warriors and scientists gather at the Oude Kerk to stage a desperate attempt to save the world from destructive robots using a risky technological experiment.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/TearsOfSteel.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/TearsOfSteel.jpg",
    releaseDate: "2012-09-26",
    voteAverage: 7.4,
    genreIds: [878, 28],
    runtime: 12,
    status: "Released",
    genres: [
      { id: 878, name: "Sci-Fi" },
      { id: 28, name: "Action" },
    ],
    imdbId: "tt2285752",
    cast: [
      { id: 1, name: "Derek de Lint", character: "Old Thom", profilePath: null },
      { id: 2, name: "Sergio Hasselbaink", character: "Barley", profilePath: null },
      { id: 3, name: "Rogier Schippers", character: "Captain", profilePath: null },
    ],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-tos-hls",
        label: "Open Movie HLS (Adaptive)",
        provider: "Demo CC",
        url: "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8",
        kind: "hls",
        quality: "1080P",
      },
      {
        id: "demo-tos-mp4",
        label: "Open Movie MP4 (Direct)",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4",
        kind: "mp4",
        quality: "720P",
      },
    ],
  },
  {
    id: 10002,
    mediaType: "movie",
    title: "Big Buck Bunny",
    tagline: "A giant, gentle rabbit faces three mischievous rodents.",
    overview:
      "A peaceful morning for a giant rabbit is disrupted by three bullying rodents. After they cross the line, Bunny prepares an elaborate woodland payback.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/BigBuckBunny.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/BigBuckBunny.jpg",
    releaseDate: "2008-04-10",
    voteAverage: 7.2,
    genreIds: [16, 35],
    runtime: 10,
    status: "Released",
    genres: [
      { id: 16, name: "Animation" },
      { id: 35, name: "Comedy" },
    ],
    imdbId: "tt1254207",
    cast: [],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-bbb-hls",
        label: "Mux Adaptive HLS",
        provider: "Demo CC",
        url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
        kind: "hls",
        quality: "1080P",
      },
      {
        id: "demo-bbb-mp4",
        label: "Direct MP4",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
        kind: "mp4",
        quality: "720P",
      },
    ],
  },
  {
    id: 10003,
    mediaType: "movie",
    title: "Sintel",
    tagline: "A lonely young woman searches for a lost dragon.",
    overview:
      "Sintel travels across harsh lands searching for Scales, a baby dragon she once rescued and befriended, uncovering a devastating truth at the end of her quest.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg",
    releaseDate: "2010-09-27",
    voteAverage: 7.8,
    genreIds: [16, 14, 12],
    runtime: 15,
    status: "Released",
    genres: [
      { id: 16, name: "Animation" },
      { id: 14, name: "Fantasy" },
      { id: 12, name: "Adventure" },
    ],
    imdbId: "tt1727587",
    cast: [
      { id: 4, name: "Halina Reijn", character: "Sintel (voice)", profilePath: null },
      { id: 5, name: "Thom Hoffman", character: "Shaman (voice)", profilePath: null },
    ],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-sintel-mp4",
        label: "Direct MP4",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4",
        kind: "mp4",
        quality: "1080P",
      },
    ],
  },
  {
    id: 10004,
    mediaType: "movie",
    title: "Elephants Dream",
    tagline: "Two travelers explore the surreal machine world.",
    overview:
      "Inside an endless mechanical labyrinth, Proog tries to convince his skeptical companion Emo of the living nature of the machine around them.",
    posterPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/ElephantsDream.jpg",
    backdropPath: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/ElephantsDream.jpg",
    releaseDate: "2006-03-24",
    voteAverage: 6.7,
    genreIds: [16, 878, 9648],
    runtime: 11,
    status: "Released",
    genres: [
      { id: 16, name: "Animation" },
      { id: 878, name: "Sci-Fi" },
    ],
    imdbId: "tt0807840",
    cast: [],
    trailerKey: null,
    seasons: [],
    recommendations: [],
    isDemo: true,
    demoStreams: [
      {
        id: "demo-ed-mp4",
        label: "Direct MP4",
        provider: "Demo CC",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
        kind: "mp4",
        quality: "720P",
      },
    ],
  },
];

export interface ChannelItem {
  id: string;
  name: string;
  providerId?: number;
  companyId?: number;
  logoPath: string | null;
  localLogo?: string;
  monogram: string;
}

export const EXPLORE_CHANNELS: ChannelItem[] = [
  { id: "netflix", name: "Netflix", providerId: 8, logoPath: null, localLogo: "/channels/netflix.webp", monogram: "N" },
  { id: "disney-plus", name: "Disney+", providerId: 337, logoPath: null, localLogo: "/channels/disney-plus.webp", monogram: "D+" },
  { id: "hbo-max", name: "HBO Max", providerId: 1899, logoPath: null, localLogo: "/channels/hbo-max.webp", monogram: "HBO" },
  { id: "prime-video", name: "Prime Video", providerId: 9, logoPath: null, localLogo: "/channels/prime-video.webp", monogram: "Prime" },
  { id: "apple-tv", name: "Apple TV+", providerId: 350, logoPath: null, localLogo: "/channels/apple-tv.webp", monogram: "tv+" },
  { id: "hulu", name: "Hulu", providerId: 15, logoPath: null, localLogo: "/channels/hulu.webp", monogram: "hulu" },
  { id: "paramount-plus", name: "Paramount+", providerId: 531, logoPath: null, localLogo: "/channels/paramount-plus.webp", monogram: "P+" },
  { id: "peacock", name: "Peacock", providerId: 386, logoPath: null, localLogo: "/channels/peacock.webp", monogram: "Peacock" },
  { id: "crunchyroll", name: "Crunchyroll", providerId: 283, logoPath: null, localLogo: "/channels/crunchyroll.webp", monogram: "CR" },
  { id: "tubi", name: "Tubi", providerId: 73, logoPath: null, localLogo: "/channels/tubi.webp", monogram: "tubi" },
  { id: "pluto-tv", name: "Pluto TV", providerId: 300, logoPath: null, localLogo: "/channels/pluto-tv.webp", monogram: "Pluto" },
  { id: "starz", name: "Starz", providerId: 43, logoPath: null, localLogo: "/channels/starz.webp", monogram: "STARZ" },
  { id: "amc-plus", name: "AMC+", providerId: 526, logoPath: null, localLogo: "/channels/amc-plus.webp", monogram: "AMC+" },
  { id: "mgm-plus", name: "MGM+", providerId: 34, logoPath: null, localLogo: "/channels/mgm-plus.webp", monogram: "MGM+" },
  { id: "marvel", name: "Marvel", companyId: 420, logoPath: "/hUzeosd33nzE5MCNsZxCGEKTXaQ.png", localLogo: "/channels/marvel.webp", monogram: "MARVEL" },
];
