import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PARKED_RE =
  /domain for sale|buy this domain|sedoparking|godaddy\.com\/park|dan\.com|just a moment\.\.\.|cf-browser-verification|access denied|attention required!\s*\|\s*cloudflare/i;
const PLAYER_RE =
  /<video\b|<iframe\b|\.m3u8\b|jwplayer|plyr|vidstack|videojs|clappr|hls\.js|embed|player/i;

const IGNORED_HOSTS = new Set([
  "example.com",
  "localhost",
  "127.0.0.1",
  "github.com",
  "raw.githubusercontent.com",
  "gist.github.com",
  "api.github.com",
  "themoviedb.org",
  "api.themoviedb.org",
  "image.tmdb.org",
  "anilist.co",
  "graphql.anilist.co",
  "myanimelist.net",
  "imdb.com",
  "youtube.com",
  "youtu.be",
  "reddit.com",
  "discord.gg",
  "twitter.com",
  "x.com",
]);

const DEFAULT_SOURCES = {
  moviebai: {
    rawUrls: [
      "https://raw.githubusercontent.com/KitsuneKode/kunai/main/.docs/provider-dossiers/tmdb-embed-aggregator-research.md",
      "https://raw.githubusercontent.com/mGhassen/Forja/main/docs/features/sources/stream-providers.md",
      "https://raw.githubusercontent.com/Ivorisnoob/OpenStream/main/docs/VIDKING_API.md",
      "https://raw.githubusercontent.com/stupside/castor/main/README.md",
    ],
    searchQueries: [
      '"embed/movie/" "{tmdb" in:file',
      '"embed/movie/" "${tmdb" in:file',
      '"/movie/{tmdbId}" in:file',
    ],
  },
  animebai: {
    rawUrls: [
      "https://raw.githubusercontent.com/realmichaelstetson/AniFlow-API/main/README.md",
      "https://raw.githubusercontent.com/vega-org/vega-app/main/README.md",
      "https://raw.githubusercontent.com/truelockmc/streambert/main/README.md",
    ],
    searchQueries: [
      '"/sub" "anilistId" "https://" in:file',
      '"stream/ani/" "sub" in:file',
      '"embed/ani" "sub" in:file',
    ],
  },
};

export function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeUrlKey(url) {
  return String(url)
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function normalizePlaceholders(rawUrl) {
  return String(rawUrl)
    .trim()
    .replace(/[),.;'"`>\]]+$/, "")
    .replace(/\$\{([^}]+)\}/g, "{$1}")
    .replace(/<([a-zA-Z_]+)>/g, "{$1}")
    .replace(/\{(tmdb_?id|tmdbid|tmdb)\}/gi, "{tmdbId}")
    .replace(/\{(imdb_?id|imdbid|imdb)\}/gi, "{imdbId}")
    .replace(/\{(anilist_?id|anilistid|anilist|ani_?id)\}/gi, "{anilistId}")
    .replace(/\{(mal_?id|malid|mal)\}/gi, "{malId}")
    .replace(/\{(season|season_?num|s)\}/gi, "{season}")
    .replace(/\{(episode|episode_?num|ep|e)\}/gi, "{episode}");
}

function labelFromUrl(url, targetName) {
  const host = hostOf(url);
  const parts = host.split(".");
  const base = parts.length >= 2 ? parts[parts.length - 2] : host;
  const titled = base.charAt(0).toUpperCase() + base.slice(1);
  if (targetName === "animebai") {
    if (/\/dub(\b|[/?#])/i.test(url)) return `${titled} (Dub)`;
    if (/\/sub(\b|[/?#])/i.test(url)) return `${titled} (Sub)`;
  }
  return titled;
}

export function extractTemplatesFromText(text, targetName) {
  const rawMatches = String(text).match(/https?:\/\/[^\s"'`<>()[\]]+/g) || [];
  const movieUrls = new Map();
  const tvUrls = new Map();
  const animeCandidates = [];

  for (const raw of rawMatches) {
    const url = normalizePlaceholders(raw);
    if (!/^https?:\/\//i.test(url)) continue;
    const host = hostOf(url);
    if (!host || IGNORED_HOSTS.has(host) || host.endsWith(".github.io")) continue;
    if (/[{}\s]/.test(host)) continue;

    if (targetName === "moviebai") {
      const normalized = url.replace(/\{id\}/gi, "{tmdbId}");
      if (/\/movie\//i.test(normalized) && /\{(tmdbId|imdbId)\}/.test(normalized)) {
        if (!movieUrls.has(host)) movieUrls.set(host, normalized);
      } else if (
        /\/(tv|series|show)\//i.test(normalized) &&
        /\{(tmdbId|imdbId)\}/.test(normalized) &&
        /\{season\}/.test(normalized) &&
        /\{episode\}/.test(normalized)
      ) {
        if (!tvUrls.has(host)) tvUrls.set(host, normalized);
      }
    } else {
      const normalized = url.replace(/\{id\}/gi, "{anilistId}");
      const isAnimePath = /\/(ani|anime|animepahe|mal|stream\/ani|stream\/mal)\b/i.test(normalized);
      const hasAnimeId = /\{(anilistId|malId)\}/.test(normalized);
      if (isAnimePath && hasAnimeId) {
        const movieUrl = normalized.replace(/\{episode\}/g, "1");
        const tvUrl = /\{episode\}/.test(normalized) ? normalized : undefined;
        const label = labelFromUrl(movieUrl, "animebai");
        const suffix = /\/dub\b/i.test(movieUrl) ? "-dub" : /\/mal\b/i.test(movieUrl) ? "-mal" : "";
        const id = `builtin-${slugify(host.split(".")[0] || label)}${suffix}`;
        animeCandidates.push({ id, label, url: movieUrl, tvUrl });
      }
    }
  }

  if (targetName === "moviebai") {
    const out = [];
    for (const [host, url] of movieUrls.entries()) {
      const label = labelFromUrl(url, "moviebai");
      const baseSlug = slugify(host.split(".").slice(0, -1).join("-") || label);
      out.push({
        id: `builtin-${baseSlug}`,
        label,
        url,
        tvUrl: tvUrls.get(host),
      });
    }
    return out;
  }

  return animeCandidates;
}

export function parseExistingProviders(source) {
  const ids = new Set();
  const urls = new Set();
  let maxServerNum = 0;

  for (const m of source.matchAll(/id:\s*["']([^"']+)["']/g)) {
    ids.add(m[1].trim().toLowerCase());
  }
  for (const m of source.matchAll(/\b(?:url|tvUrl):\s*["']([^"']+)["']/g)) {
    urls.add(normalizeUrlKey(m[1]));
  }
  for (const m of source.matchAll(/name:\s*["']Server\s+(\d+)\b/g)) {
    maxServerNum = Math.max(maxServerNum, Number(m[1]));
  }
  return { ids, urls, maxServerNum };
}

export function normalizeCandidate(raw) {
  if (!raw || typeof raw !== "object") return null;
  const url = normalizePlaceholders(raw.url || raw.movieUrl || "");
  const tvUrl = raw.tvUrl || raw.episodeUrl ? normalizePlaceholders(raw.tvUrl || raw.episodeUrl) : "";
  const rawName = String(raw.name || raw.label || "").trim();
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (tvUrl && !/^https?:\/\//i.test(tvUrl)) return null;

  const hostLabel = hostOf(url);
  const label = rawName.replace(/^Server\s+\d+\s*[·\-:]\s*/i, "").trim() || hostLabel;
  const rawId = raw.id ? slugify(raw.id) : slugify(label);
  const id = rawId.startsWith("builtin-") ? rawId : `builtin-${rawId}`;

  return { id, label, url, tvUrl: tvUrl || undefined };
}

export function extractCandidates(payload, targetName) {
  let list = [];
  if (Array.isArray(payload)) {
    list = payload;
  } else if (payload && typeof payload === "object") {
    if (Array.isArray(payload[targetName])) list = payload[targetName];
    else if (Array.isArray(payload.servers)) list = payload.servers;
    else if (Array.isArray(payload.providers)) list = payload.providers;
  }
  return list.map(normalizeCandidate).filter(Boolean);
}

export function expandSampleUrl(template, sampleIds) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) =>
    sampleIds[key] != null ? encodeURIComponent(String(sampleIds[key])) : match,
  );
}

export async function checkServerHealth(candidate, sampleIds, fetchImpl = fetch, timeoutMs = 8000) {
  const testUrl = expandSampleUrl(candidate.url, sampleIds);
  if (/[{}]/.test(testUrl)) {
    return { ok: false, reason: `unresolved placeholder in ${testUrl}` };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(testUrl, {
      method: "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    if (res.status !== 200) {
      return { ok: false, reason: `HTTP ${res.status}` };
    }
    const text = (await res.text()).slice(0, 32768);
    if (PARKED_RE.test(text)) {
      return { ok: false, reason: "parked, spam, or challenged page" };
    }
    if (!PLAYER_RE.test(text)) {
      return { ok: false, reason: "missing player/embed HTML markers" };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return { ok: false, reason: err?.name === "AbortError" ? "timeout" : String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

export function dedupeAgainstOpenPrs(candidates, openPrs) {
  const haystack = openPrs.map((pr) => `${pr.title || ""}\n${pr.body || ""}`.toLowerCase()).join("\n");
  return candidates.filter((c) => {
    const idHit = haystack.includes(c.id.toLowerCase());
    const urlHit = haystack.includes(normalizeUrlKey(c.url));
    return !idHit && !urlHit;
  });
}

export function appendProvidersToSource(source, additions, startNum) {
  const match = source.match(/(export const DEFAULT_PROVIDERS[\s\S]*?)(\n\];)/);
  if (!match) {
    throw new Error("Could not find DEFAULT_PROVIDERS array closing bracket");
  }
  const blocks = additions.map((c, idx) => {
    const num = startNum + idx + 1;
    const lines = [
      "  {",
      `    id: ${JSON.stringify(c.id)},`,
      `    name: ${JSON.stringify(`Server ${num} · ${c.label}`)},`,
      '    type: "embed-template",',
      `    url: ${JSON.stringify(c.url)},`,
    ];
    if (c.tvUrl) lines.push(`    tvUrl: ${JSON.stringify(c.tvUrl)},`);
    lines.push("    enabled: true,");
    lines.push("  },");
    return lines.join("\n");
  });
  return source.replace(match[0], `${match[1]}\n${blocks.join("\n")}${match[2]}`);
}

async function fetchOpenPrs(repo, token) {
  if (!repo || !token) return [];
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=100`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "user-agent": "player-server-bot/1.0",
    },
  });
  if (!res.ok) {
    console.warn(`Warning: failed to list open PRs for ${repo} (HTTP ${res.status})`);
    return [];
  }
  return res.json();
}

async function discoverFromGitHub(targetName, token) {
  const spec = DEFAULT_SOURCES[targetName];
  if (!spec) return [];

  const texts = [];
  for (const rawUrl of spec.rawUrls) {
    try {
      const res = await fetch(rawUrl, { headers: { "user-agent": "player-server-bot/1.0" } });
      if (res.ok) texts.push(await res.text());
    } catch (err) {
      console.warn(`Warning: failed to fetch ${rawUrl}: ${err?.message || err}`);
    }
  }

  if (token) {
    for (const q of spec.searchQueries) {
      try {
        const res = await fetch(
          `https://api.github.com/search/code?q=${encodeURIComponent(q)}&per_page=5`,
          {
            headers: {
              accept: "application/vnd.github+json",
              authorization: `Bearer ${token}`,
              "user-agent": "player-server-bot/1.0",
            },
          },
        );
        if (!res.ok) {
          console.warn(`Warning: GitHub code search failed (HTTP ${res.status}) for ${q}`);
          continue;
        }
        const data = await res.json();
        for (const item of data.items || []) {
          const rawUrl = String(item.html_url || "")
            .replace("https://github.com/", "https://raw.githubusercontent.com/")
            .replace("/blob/", "/");
          if (!rawUrl.startsWith("https://raw.githubusercontent.com/")) continue;
          const fileRes = await fetch(rawUrl, { headers: { "user-agent": "player-server-bot/1.0" } });
          if (fileRes.ok) texts.push(await fileRes.text());
        }
      } catch (err) {
        console.warn(`Warning: search query error for ${q}: ${err?.message || err}`);
      }
    }
  }

  const discovered = [];
  for (const text of texts) {
    discovered.push(...extractTemplatesFromText(text, targetName));
  }
  return discovered;
}

export async function run() {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const targetName = getArg("--target") || process.env.SYNC_TARGET;
  const repo = getArg("--repo") || process.env.GITHUB_REPOSITORY || "";
  const providersFile = getArg("--providers-file") || "src/lib/default-providers.ts";
  const summaryPath = getArg("--summary") || path.resolve("sync-summary.json");
  const sampleIds = JSON.parse(getArg("--sample-ids") || process.env.SYNC_SAMPLE_IDS || "{}");
  const feedUrl = getArg("--feed-url") || process.env.FEED_URL || "";
  const dryRun = args.includes("--dry-run");
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";

  if (!targetName) {
    throw new Error("Missing --target <moviebai|animebai>");
  }

  const source = readFileSync(providersFile, "utf8");
  const existing = parseExistingProviders(source);

  let candidates;
  if (feedUrl) {
    console.log(`Fetching candidates from configured feed: ${feedUrl}`);
    const feedRes = await fetch(feedUrl, { headers: { "user-agent": "player-server-bot/1.0" } });
    if (!feedRes.ok) throw new Error(`Feed request failed: HTTP ${feedRes.status}`);
    candidates = extractCandidates(await feedRes.json(), targetName);
  } else {
    console.log(`Auto-discovering ${targetName} player servers from public GitHub lists...`);
    candidates = await discoverFromGitHub(targetName, token);
  }

  const seenIds = new Set(existing.ids);
  const seenUrls = new Set(existing.urls);
  const uniqueNew = [];
  const skipped = [];

  for (const c of candidates) {
    const urlKey = normalizeUrlKey(c.url);
    if (seenIds.has(c.id.toLowerCase()) || seenUrls.has(urlKey)) {
      skipped.push({ id: c.id, label: c.label, reason: "already exists" });
      continue;
    }
    seenIds.add(c.id.toLowerCase());
    seenUrls.add(urlKey);
    uniqueNew.push(c);
  }

  const openPrs = await fetchOpenPrs(repo, token);
  const afterPrDedupe = dedupeAgainstOpenPrs(uniqueNew, openPrs);
  for (const c of uniqueNew) {
    if (!afterPrDedupe.includes(c)) {
      skipped.push({ id: c.id, label: c.label, reason: "already in open PR" });
    }
  }

  const healthy = [];
  for (const c of afterPrDedupe) {
    const health = await checkServerHealth(c, sampleIds);
    if (health.ok) {
      healthy.push({ ...c, status: health.status });
    } else {
      skipped.push({ id: c.id, label: c.label, reason: `health check failed: ${health.reason}` });
    }
  }

  if (healthy.length > 0 && !dryRun) {
    const updated = appendProvidersToSource(source, healthy, existing.maxServerNum);
    writeFileSync(providersFile, updated, "utf8");
  }

  const summary = {
    target: targetName,
    repo,
    hasChanges: healthy.length > 0,
    added: healthy,
    skipped,
    dryRun,
  };
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
  console.log(`Done: ${candidates.length} discovered, ${healthy.length} new healthy server(s), ${skipped.length} skipped.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
