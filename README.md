# Moviebai

Cross-platform Movie & TV app built with **Tauri v2**, **Svelte 5**, **TypeScript**, and **hls.js** targeting Windows/macOS/Linux desktop and Android (with iOS ready on macOS).

## Features

- **MovieBoxTV-style dark cinema UI**: Hero banner, Continue Watching, horizontal poster carousels, Explore/Search with Type/Genre/Year filters, Watchlist, and Watch/Detail view with Seasons/Episodes, Cast, Trailers, and Recommendations.
- **Multi-source video player**: Adaptive HLS (`.m3u8`) via `hls.js`, direct `.mp4` playback, HLS quality switching, remote & local `.srt`/`.vtt` subtitles (auto-converted to WebVTT), server switcher, and sandboxed iframe embed fallback.
- **Offline movies**: Choose **Download** on a movie with a direct MP4 or WebM source, then open **Downloads** from the app menu to watch or remove the local copy. Downloads run while the app is open. HLS and iframe sources require a separate direct video source for downloads.
- **Rust CORS Proxy**: Built-in Tauri `proxy_fetch_bytes` / `proxy_fetch_text` commands (using `reqwest` with `rustls-tls`) forward custom headers and bypass WebView CORS limits on desktop and mobile.
- **Pluggable Media Providers** (configured in Settings):
  - **Stremio Addons** (`.../manifest.json`)
  - **Jellyfin** (server URL + API key)
  - **Embed URL Templates** (`{tmdbId}`, `{imdbId}`, `{type}`, `{season}`, `{episode}`)
  - **Custom JSON Endpoints**
  - Direct URL paste inside the player
- **Local-first storage**: TMDB key (or `.env` `VITE_TMDB_API_KEY`), providers, watchlist, and playback progress stored in `localStorage`. Includes Creative Commons demo titles when no TMDB key is configured.

## Development

### Automatic playback servers

Twenty movie and TV embed endpoints are bundled, including VidFast, VidAPI,
Nontongo, VidStuck, ZxcStream, VidBolt, VAPlayer, VidSrcMe, Videasy, VidLink,
a ZxcStream mirror, VidSrc.to, VidSrc.cc, 2Embed, VidSrc.pm, CineSrc, UpCloud,
Vidmoly, VidSrc.sh, and Vidcore.
Opening a title generates its server URLs from TMDB/IMDb IDs; changing episodes
updates the season and episode automatically. Templates requiring IMDb are omitted
when that ID is missing. Use the server buttons or Try Next Server to switch.
Provider availability and playback are not guaranteed; mirrors can share outages.

Disable unwanted servers in Settings and save. Saved providers take precedence
over bundled defaults with the same ID. Removing a default makes it return on the
next reload; disable it to keep it off. Set `VITE_DEFAULT_PROVIDERS` to a JSON array
to replace the bundled defaults, or `[]` to omit defaults (saved providers remain).
Restart Vite or rebuild the app after changing this environment variable.

Embedded players manage their own controls and subtitles. Moviebai's native video
progress tracking and failure detection do not apply inside third-party iframes.
Fallback selection is manual: an iframe load event cannot confirm video playback.

Template sources inspected on December 8, 2026:
- [OnlyFlix](https://onlyflix.to/clayface/): VidFast, VidAPI, Nontongo.
- [Yumeflix server configuration](https://yumeflix.site/assets/ServerPicker-2HfJdYdV.js):
  thirteen additional endpoints; the duplicate VidFast endpoint is omitted.
- [SFlix movie](https://sflix.win/movie/the-hunger-games-sunrise-on-the-reaping-56664/)
  and [TV](https://sflix.win/series/mobland-50327/): UpCloud, Vidmoly,
  VidSrc.sh, and Vidcore, resolved through their page's public AJAX URLs.
- [Movies2Watch](https://movies2watch.watch/movie/the-hunger-games-sunrise-on-the-reaping-56664/):
  shares those four providers; its VidFast domain is not counted as another provider.

These observations verify URL construction, not streaming availability. Moviebai
uses the provider templates directly, without depending on site-specific AJAX tokens.

```bash
pnpm install
cp .env.example .env   # optional: set VITE_TMDB_API_KEY
```

### Desktop

```bash
pnpm tauri dev
pnpm tauri build
```

### Android (Windows/macOS/Linux)

Requires Android SDK (`ANDROID_HOME`), NDK (`NDK_HOME`), JDK (`JAVA_HOME`), and Rust Android targets.

```bash
pnpm tauri android dev
pnpm tauri android build
```

### iOS (macOS + Xcode)

```bash
pnpm tauri ios init
pnpm tauri ios dev
```

## Verification

```bash
pnpm check
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
```
