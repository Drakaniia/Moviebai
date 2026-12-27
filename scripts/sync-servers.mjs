import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PARKED_RE = /domain for sale|buy this domain|sedoparking|godaddy\.com\/park|dan\.com/i;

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
    .replace(/\/+$/, "");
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
  const url = String(raw.url || raw.movieUrl || "").trim();
  const tvUrl = String(raw.tvUrl || raw.episodeUrl || "").trim();
  const rawName = String(raw.name || raw.label || "").trim();
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (tvUrl && !/^https?:\/\//i.test(tvUrl)) return null;

  const hostLabel = new URL(url).hostname.replace(/^www\./, "");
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
      headers: { "user-agent": "player-server-bot/1.0" },
    });
    if (res.status < 200 || res.status >= 400) {
      return { ok: false, reason: `HTTP ${res.status}` };
    }
    const text = (await res.text()).slice(0, 8192);
    if (PARKED_RE.test(text)) {
      return { ok: false, reason: "looks like a parked domain" };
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

  if (!targetName) {
    throw new Error("Missing --target <moviebai|animebai>");
  }

  if (!feedUrl) {
    console.log(`No feed URL configured for ${targetName}. Skipping.`);
    writeFileSync(summaryPath, JSON.stringify({ target: targetName, repo, added: [], skipped: [], hasChanges: false }, null, 2));
    return;
  }

  const source = readFileSync(providersFile, "utf8");
  const existing = parseExistingProviders(source);

  const feedRes = await fetch(feedUrl, { headers: { "user-agent": "player-server-bot/1.0" } });
  if (!feedRes.ok) throw new Error(`Feed request failed: HTTP ${feedRes.status}`);
  const candidates = extractCandidates(await feedRes.json(), targetName);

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

  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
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

  const summary = { target: targetName, repo, hasChanges: healthy.length > 0, added: healthy, skipped, dryRun };
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
  console.log(`Done: ${healthy.length} new healthy server(s), ${skipped.length} skipped.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
