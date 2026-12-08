const AD_DOMAIN_SUFFIXES = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "googletagmanager.com",
  "google-analytics.com",
  "imasdk.googleapis.com",
  "dai.google.com",
  "adservice.google.com",
  "popads.net",
  "popcash.net",
  "propellerads.com",
  "propellerpops.com",
  "adsterra.com",
  "adsterratools.com",
  "exoclick.com",
  "juicyads.com",
  "trafficjunky.net",
  "clickadu.com",
  "hilltopads.net",
  "hilltopads.com",
  "monetag.com",
  "galaksion.com",
  "a-ads.com",
  "admaven.com",
  "ad-maven.com",
  "pushground.com",
  "richpush.co",
  "evadav.com",
  "onclkds.com",
  "onclickalgo.com",
  "onclickmax.com",
  "acscdn.com",
  "tsyndicate.com",
  "realsrv.com",
  "betteradsystem.com",
  "magsrv.com",
  "dtscout.com",
  "histats.com",
  "amung.us",
  "mc.yandex.ru",
  "adskeeper.com",
  "mgid.com",
  "taboola.com",
  "outbrain.com",
  "revcontent.com",
  "criteo.com",
  "pubmatic.com",
  "rubiconproject.com",
  "openx.net",
  "adnxs.com",
  "casalemedia.com",
  "smartadserver.com",
  "bidswitch.net",
  "spotxchange.com",
  "spotx.tv",
  "springserve.com",
  "innovid.com",
  "teads.tv",
  "scorecardresearch.com",
  "quantserve.com",
  "hotjar.com",
  "clarity.ms",
  "adsco.re",
  "adform.net",
  "adsafeprotected.com",
  "moatads.com",
  "doubleverify.com",
  "amazon-adsystem.com",
  "ads-twitter.com",
  "connect.facebook.net",
  "analytics.tiktok.com",
  "bat.bing.com",
  "exosrv.com",
  "adtng.com",
  "adspyglass.com",
  "adnium.com",
  "adcash.com",
  "coinzilla.com",
  "bitmedia.io",
  "onclickperformance.com",
  "pushame.com",
  "pushance.com",
  "notifpush.com",
  "zedo.com",
  "yieldmo.com",
  "indexww.com",
  "lijit.com",
  "sonobi.com",
  "sharethrough.com",
  "triplelift.com",
  "33across.com",
  "undertone.com",
  "kargo.com",
  "conversantmedia.com",
  "tremorhub.com",
  "rhythmone.com",
  "adsbynimbus.com",
  "adition.com",
  "adkernel.com",
  "ero-advertising.com",
  "trafficstars.com",
  "traffichunt.com",
  "plugrush.com",
  "bidgear.com",
  "vdo.ai",
  "primis.tech",
  "aniview.com",
  "connatix.com",
  "tagivi.com",
  "createlouisville.org",
  "a.cineflix.st",
  "a2.cineflix.st",
  "highperformanceformat.com",
  "topcreativeformat.com",
  "effectivegatecpm.com",
  "profitableratecpm.com",
  "profitabledisplaynetwork.com",
  "wayfarerorthodox.com",
  "adsterracdn.com",
  "al5sm.com",
  "quge5.com",
  "gizokraijaw.net",
  "tzegilo.com",
  "groleegni.net",
  "thubanoa.com",
  "acint.net",
  "acloudimages.com",
  "adtglx.com",
  "glxcdn.com",
  "in-page-push.com",
  "pushnest.com",
  "pushub.net",
  "pushwhy.com",
  "pushengage.com",
  "izooto.com",
  "gravitec.net",
  "webpushs.com",
  "popunder.net",
  "popmyads.com",
  "poptraff.com",
  "adxadserv.com",
  "adxpansion.com",
  "ad-delivery.net",
  "cloudimagesb.com",
  "pemsrv.com",
  "exdynsrv.com",
  "dolohen.com",
  "propu.sh",
  "o333o.com",
  "5gvci.com",
  "3nbf4.com",
  "fpyf8.com",
  "nap5k.com",
  "madurird.com",
  "alwingulla.com",
  "grookilteepsou.net",
  "upskittyan.com",
  "stoampaliy.net",
  "otieu.com",
  "preferencenail.com",
  "whecloud.com",
  "glizauvo.net",
  "ouphorti.com",
  "choupsee.com",
  "vemtoutcheeg.com",
  "couphaung.com",
] as const;

const SAFE_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "tauri.localhost",
  "api.themoviedb.org",
  "image.tmdb.org",
]);

const AD_URL_PATTERN =
  /(\/|_|\.)(pagead|adserver|adsystem|popunder|popupad|adsbygoogle|ima3\.js|prebid|vast\.xml|vmap\.xml|vast\.php|vast|vmap|vpaid|adtag|ad_tag|ad-tag|adbreak|ad_break|adverts|preroll|midroll|postroll|ad_segment|ads\.js|ad\.js|pop\.js|popup\.js|popunder\.js|show_ads|adview|adclick|trackad|adtrack|banner_ad|video_ad|videoad|sbar\.json|in-page-push|inpagepush|socialbar|social-bar|aclib|ntfc\.php|apu\.php|vignette)(\/|\?|\.|_|-|$)/i;

// Rotating-domain ad script & Social Bar/In-Page Push loader signatures (Adsterra, Monetag, Galaksion)
const AD_LOADER_PATH_PATTERN =
  /^(\/\d{1,2}\/[0-9a-f]{32}(\.js)?|\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}\.js|\/[0-9a-f]{32}\/invoke\.js|\/40[01]\/\d+|\/pfe\/current\/tag\.min\.js|\/pixel\/(ase|sbe|sbs))$/i;

export function isAdHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host || SAFE_HOSTS.has(host)) return false;
  return AD_DOMAIN_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

export function isAdUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("blob:") || trimmed.startsWith("data:")) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if (SAFE_HOSTS.has(host)) {
      return false;
    }
    if (isAdHost(host)) {
      return true;
    }
    if (AD_LOADER_PATH_PATTERN.test(parsed.pathname)) {
      return true;
    }
    return AD_URL_PATTERN.test(`${parsed.pathname}${parsed.search}`);
  } catch {
    return false;
  }
}

export interface HlsFilterResult {
  manifest: string;
  blockedSegments: number;
}

function resolveSegmentUrl(uri: string, baseUrl: string): string {
  try {
    return new URL(uri, baseUrl).toString();
  } catch {
    return uri;
  }
}

/**
 * Strips SSAI/DAI ad cue blocks and ad-domain segments from an HLS media playlist
 * while leaving master playlists and legitimate video segments intact.
 */
export function filterHlsPlaylist(
  manifestText: string,
  baseUrl: string,
): HlsFilterResult {
  if (!manifestText.includes("#EXTM3U")) {
    return { manifest: manifestText, blockedSegments: 0 };
  }

  const lines = manifestText.split(/\r?\n/);
  const out: string[] = [];
  let inCueAd = false;
  let pendingSegmentTags: string[] = [];
  let blockedSegments = 0;

  const flushPending = () => {
    if (pendingSegmentTags.length > 0) {
      out.push(...pendingSegmentTags);
      pendingSegmentTags = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith("#EXT-X-CUE-OUT")) {
      inCueAd = true;
      pendingSegmentTags = [];
      continue;
    }

    if (trimmed.startsWith("#EXT-X-CUE-IN")) {
      inCueAd = false;
      pendingSegmentTags = [];
      continue;
    }

    if (
      trimmed.startsWith("#EXT-X-SCTE35") ||
      trimmed.startsWith("#EXT-OATCLS-SCTE35") ||
      trimmed.startsWith("#EXT-X-SPLICEPOINT-SCTE35") ||
      (trimmed.startsWith("#EXT-X-DATERANGE") &&
        /scte35|com\.apple\.hls\.interstitial|x-asset-uri|x-asset-list|class=["']?ad/i.test(
          trimmed,
        ))
    ) {
      continue;
    }

    if (inCueAd) {
      if (trimmed && !trimmed.startsWith("#")) {
        blockedSegments += 1;
      }
      continue;
    }

    if (trimmed.startsWith("#EXT-X-MAP:") || trimmed.startsWith("#EXT-X-KEY:")) {
      const uriMatch = trimmed.match(/URI="([^"]+)"/i);
      if (uriMatch?.[1] && isAdUrl(resolveSegmentUrl(uriMatch[1], baseUrl))) {
        blockedSegments += 1;
        continue;
      }
    }

    if (!trimmed) {
      flushPending();
      out.push(line);
      continue;
    }

    if (
      trimmed.startsWith("#EXTINF:") ||
      trimmed.startsWith("#EXT-X-BYTERANGE:") ||
      trimmed === "#EXT-X-DISCONTINUITY"
    ) {
      pendingSegmentTags.push(line);
      continue;
    }

    if (trimmed.startsWith("#")) {
      flushPending();
      out.push(line);
      continue;
    }

    // Segment or variant URI line
    const resolved = resolveSegmentUrl(trimmed, baseUrl);
    const isVariant = pendingSegmentTags.length === 0 && out.at(-1)?.startsWith("#EXT-X-STREAM-INF");
    if (!isVariant && isAdUrl(resolved)) {
      blockedSegments += 1;
      pendingSegmentTags = [];
      continue;
    }

    flushPending();
    out.push(line);
  }

  flushPending();
  return {
    manifest: out.join("\n"),
    blockedSegments,
  };
}
