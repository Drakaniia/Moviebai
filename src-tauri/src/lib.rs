use reqwest::header::{HeaderMap, HeaderName, HeaderValue, USER_AGENT};
use reqwest::redirect::Policy;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::Manager;
use url::Url;

mod downloads;
#[cfg(desktop)]
mod tray;

const MAX_PROXY_BYTES: usize = 50 * 1024 * 1024;
const MAX_PROBE_BYTES: usize = 128 * 1024;
const DEFAULT_USER_AGENT: &str = "Moviebai/0.1 (Tauri)";
const PROBE_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const AD_DOMAIN_SUFFIXES: &[&str] = &[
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
];

const SAFE_HOSTS: &[&str] = &[
    "localhost",
    "127.0.0.1",
    "tauri.localhost",
    "api.themoviedb.org",
    "image.tmdb.org",
];

const AD_PATH_MARKERS: &[&str] = &[
    "/pagead",
    "/adserver",
    "/adsystem",
    "/popunder",
    "/popupad",
    "adsbygoogle",
    "ima3.js",
    "/prebid",
    "vast.xml",
    "vmap.xml",
    "vast.php",
    "/vast",
    "/vmap",
    "/vpaid",
    "/adtag",
    "/ad_tag",
    "/ad-tag",
    "/adbreak",
    "/ad_break",
    "/adverts",
    "/preroll",
    "/midroll",
    "/postroll",
    "ad_segment",
    "/ads.js",
    "/ad.js",
    "/pop.js",
    "/popup.js",
    "/popunder.js",
    "/show_ads",
    "/adview",
    "/adclick",
    "/trackad",
    "/adtrack",
    "banner_ad",
    "video_ad",
    "/videoad",
    "/sbar.json",
    "/in-page-push",
    "/inpagepush",
    "/socialbar",
    "/social-bar",
    "/aclib",
    "/ntfc.php",
    "/apu.php",
    "/vignette",
];

const ADBLOCK_INIT_SCRIPT: &str = r#"
(() => {
  if (window.__moviebaiAdblockInit) return;
  window.__moviebaiAdblockInit = true;

  const AD_HOSTS = [
    "doubleclick.net","googlesyndication.com","googleadservices.com","googletagmanager.com",
    "google-analytics.com","imasdk.googleapis.com","dai.google.com","adservice.google.com",
    "popads.net","popcash.net","propellerads.com","propellerpops.com","adsterra.com",
    "adsterratools.com","exoclick.com","juicyads.com","trafficjunky.net","clickadu.com",
    "hilltopads.net","hilltopads.com","monetag.com","galaksion.com","a-ads.com",
    "admaven.com","ad-maven.com","pushground.com","richpush.co","evadav.com",
    "onclkds.com","onclickalgo.com","onclickmax.com","acscdn.com","tsyndicate.com",
    "realsrv.com","betteradsystem.com","magsrv.com","dtscout.com","histats.com",
    "amung.us","mc.yandex.ru","adskeeper.com","mgid.com","taboola.com","outbrain.com",
    "revcontent.com","criteo.com","pubmatic.com","rubiconproject.com","openx.net",
    "adnxs.com","casalemedia.com","smartadserver.com","bidswitch.net","spotxchange.com",
    "spotx.tv","springserve.com","innovid.com","teads.tv","scorecardresearch.com",
    "quantserve.com","hotjar.com","clarity.ms","adsco.re","adform.net",
    "adsafeprotected.com","moatads.com","doubleverify.com","amazon-adsystem.com",
    "ads-twitter.com","connect.facebook.net","analytics.tiktok.com","bat.bing.com",
    "exosrv.com","adtng.com","adspyglass.com","adnium.com","adcash.com",
    "coinzilla.com","bitmedia.io","onclickperformance.com","pushame.com","pushance.com",
    "notifpush.com","zedo.com","yieldmo.com","indexww.com","lijit.com","sonobi.com",
    "sharethrough.com","triplelift.com","33across.com","undertone.com","kargo.com",
    "conversantmedia.com","tremorhub.com","rhythmone.com","adsbynimbus.com",
    "adition.com","adkernel.com","ero-advertising.com","trafficstars.com",
    "traffichunt.com","plugrush.com","bidgear.com","vdo.ai","primis.tech",
    "aniview.com","connatix.com","tagivi.com","createlouisville.org",
    "a.cineflix.st","a2.cineflix.st","highperformanceformat.com","topcreativeformat.com",
    "effectivegatecpm.com","profitableratecpm.com","profitabledisplaynetwork.com",
    "wayfarerorthodox.com","adsterracdn.com","al5sm.com","quge5.com",
    "gizokraijaw.net","tzegilo.com","groleegni.net","thubanoa.com","acint.net",
    "acloudimages.com","adtglx.com","glxcdn.com","in-page-push.com","pushnest.com",
    "pushub.net","pushwhy.com","pushengage.com","izooto.com","gravitec.net",
    "webpushs.com","popunder.net","popmyads.com","poptraff.com","adxadserv.com",
    "adxpansion.com","ad-delivery.net","cloudimagesb.com","pemsrv.com","exdynsrv.com",
    "dolohen.com","propu.sh","o333o.com","5gvci.com","3nbf4.com","fpyf8.com",
    "nap5k.com","madurird.com","alwingulla.com","grookilteepsou.net","upskittyan.com",
    "stoampaliy.net","otieu.com","preferencenail.com","whecloud.com","glizauvo.net",
    "ouphorti.com","choupsee.com","vemtoutcheeg.com","couphaung.com"
  ];
  const SAFE_HOSTS = new Set(["localhost","127.0.0.1","tauri.localhost","api.themoviedb.org","image.tmdb.org"]);
  const AD_PATH_RE = /(\/|_|\.)(pagead|adserver|adsystem|popunder|popupad|adsbygoogle|ima3\.js|prebid|vast\.xml|vmap\.xml|vast\.php|vast|vmap|vpaid|adtag|ad_tag|ad-tag|adbreak|ad_break|adverts|preroll|midroll|postroll|ad_segment|ads\.js|ad\.js|pop\.js|popup\.js|popunder\.js|show_ads|adview|adclick|trackad|adtrack|banner_ad|video_ad|videoad|sbar\.json|in-page-push|inpagepush|socialbar|social-bar|aclib|ntfc\.php|apu\.php|vignette)(\/|\?|\.|_|-|$)/i;
  const AD_LOADER_PATH_RE = /^(\/\d{1,2}\/[0-9a-f]{32}(\.js)?|\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}\.js|\/[0-9a-f]{32}\/invoke\.js|\/40[01]\/\d+|\/pfe\/current\/tag\.min\.js|\/pixel\/(ase|sbe|sbs))$/i;
  const VAST_RE = /(vast|vmap|vpaid)/i;
  const EMPTY_VAST_XML = '<VAST version="3.0"></VAST>';

  const isAdUrl = (raw) => {
    if (!raw || typeof raw !== "string") return false;
    const s = raw.trim();
    if (!s || s.startsWith("blob:") || s.startsWith("data:")) return false;
    try {
      const u = new URL(s, window.location.href);
      if (u.protocol !== "http:" && u.protocol !== "https:") return false;
      const h = u.hostname.toLowerCase().replace(/\.$/, "");
      if (SAFE_HOSTS.has(h)) return false;
      if (AD_HOSTS.some((d) => h === d || h.endsWith("." + d))) return true;
      if (AD_LOADER_PATH_RE.test(u.pathname)) return true;
      return AD_PATH_RE.test(u.pathname + u.search);
    } catch {
      return false;
    }
  };

  // Block popups on all frames while returning a harmless Window stub so embed
  // anti-sandbox checks (e.g. `const w = window.open(...); if (!w || w.closed)`) pass.
  const createFakeWindow = () => {
    const fakeDoc = {
      open: () => fakeDoc,
      write: () => {},
      writeln: () => {},
      close: () => {},
      title: "",
      body: { innerHTML: "" }
    };
    const fakeLoc = {
      href: "about:blank",
      assign: () => {},
      replace: () => {},
      reload: () => {}
    };
    const fakeWin = {
      closed: false,
      opener: window,
      location: fakeLoc,
      document: fakeDoc,
      focus: () => {},
      blur: () => {},
      postMessage: () => {},
      close: () => { fakeWin.closed = true; },
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    return fakeWin;
  };
  const blockedOpen = () => createFakeWindow();
  try {
    blockedOpen.toString = () => "function open() { [native code] }";
  } catch {}
  try {
    Object.defineProperty(window, "open", {
      value: blockedOpen,
      writable: false,
      configurable: true
    });
  } catch {
    window.open = blockedOpen;
  }

  // Only run aggressive DOM/network/click-jacking shields inside embed subframes
  if (window === window.top) return;

  window.alert = () => {};
  window.confirm = () => false;
  window.prompt = () => null;

  // Neutralize Adcash global (aclib) and browser push notification prompts inside embeds
  try {
    const noop = () => {};
    Object.defineProperty(window, "aclib", {
      value: Object.freeze({
        runPop: noop,
        runAutoTag: noop,
        runBanner: noop,
        runInterstitial: noop,
        runInPagePush: noop,
        runSlider: noop
      }),
      writable: false,
      configurable: false
    });
  } catch {}
  try {
    if (typeof Notification !== "undefined") {
      Notification.requestPermission = () => Promise.resolve("denied");
    }
  } catch {}

  // Block programmatic <a target="_blank|_top|_parent"> or ad-URL clicks and ad form submits
  const isBlockedTarget = (t) => t === "_blank" || t === "_top" || t === "_parent";
  const origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    const href = this.getAttribute("href") || "";
    if (isBlockedTarget(this.target) || isAdUrl(href)) return;
    return origAnchorClick.apply(this, arguments);
  };
  const origFormSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function() {
    const action = this.getAttribute("action") || "";
    if (isBlockedTarget(this.target) || isAdUrl(action)) return;
    return origFormSubmit.apply(this, arguments);
  };

  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function(input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      if (isAdUrl(url)) {
        if (VAST_RE.test(url)) {
          return Promise.resolve(
            new Response(EMPTY_VAST_XML, {
              status: 200,
              headers: { "Content-Type": "application/xml" }
            })
          );
        }
        return Promise.resolve(new Response("", { status: 204, statusText: "Blocked" }));
      }
      return origFetch.apply(this, arguments);
    };
  }

  const origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    const u = String(url || "");
    this.__mbBlocked = isAdUrl(u);
    this.__mbVast = this.__mbBlocked && VAST_RE.test(u);
    return origXhrOpen.apply(this, arguments);
  };
  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function() {
    if (this.__mbBlocked) {
      if (this.__mbVast) {
        try {
          Object.defineProperty(this, "status", { get: () => 200 });
          Object.defineProperty(this, "readyState", { get: () => 4 });
          Object.defineProperty(this, "responseText", { get: () => EMPTY_VAST_XML });
          Object.defineProperty(this, "response", { get: () => EMPTY_VAST_XML });
          this.dispatchEvent(new Event("readystatechange"));
          this.dispatchEvent(new ProgressEvent("load"));
          this.dispatchEvent(new ProgressEvent("loadend"));
        } catch {}
        return;
      }
      try { this.abort(); } catch {}
      return;
    }
    return origXhrSend.apply(this, arguments);
  };

  if (navigator.sendBeacon) {
    const origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => isAdUrl(String(url || "")) ? true : origBeacon(url, data);
  }

  const origSetAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, value) {
    const lower = String(name || "").toLowerCase();
    if (
      (lower === "src" || lower === "href") &&
      (this.tagName === "SCRIPT" || this.tagName === "IFRAME" || this.tagName === "A" || this.tagName === "IMG" || this.tagName === "LINK" || this.tagName === "SOURCE") &&
      isAdUrl(String(value || ""))
    ) {
      return;
    }
    return origSetAttr.apply(this, arguments);
  };

  // Also intercept .src / .href property assignments used by dynamic ad loaders
  const guardProp = (proto, prop) => {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (!desc || !desc.set || !desc.get) return;
    Object.defineProperty(proto, prop, {
      configurable: true,
      enumerable: desc.enumerable,
      get() { return desc.get.call(this); },
      set(val) {
        if (isAdUrl(String(val || ""))) return;
        return desc.set.call(this, val);
      }
    });
  };
  try {
    guardProp(HTMLScriptElement.prototype, "src");
    guardProp(HTMLIFrameElement.prototype, "src");
    guardProp(HTMLImageElement.prototype, "src");
    guardProp(HTMLSourceElement.prototype, "src");
    guardProp(HTMLLinkElement.prototype, "href");
    guardProp(HTMLAnchorElement.prototype, "href");
  } catch {}

  const isAdElement = (node) => {
    if (!(node instanceof Element)) return false;
    if (node.matches("ins.adsbygoogle, [data-ad-slot], [class*='popunder'], [id*='popunder']")) {
      return true;
    }
    if (node.tagName === "SCRIPT" || node.tagName === "IFRAME") {
      const src = node.getAttribute("src") || "";
      if (isAdUrl(src)) return true;
    }
    return false;
  };

  const origAppend = Node.prototype.appendChild;
  Node.prototype.appendChild = function(node) {
    if (isAdElement(node) || (this === document.documentElement && node instanceof Element && node.tagName === "IFRAME")) {
      return node;
    }
    return origAppend.apply(this, arguments);
  };
  const origInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function(node, ref) {
    if (isAdElement(node) || (this === document.documentElement && node instanceof Element && node.tagName === "IFRAME")) {
      return node;
    }
    return origInsertBefore.apply(this, arguments);
  };

  const injectStyle = () => {
    const style = document.createElement("style");
    style.textContent = `
      html > iframe,
      ins.adsbygoogle, [id*="ad-overlay"], [class*="ad-overlay"],
      [class*="popunder"], [id*="popunder"], [data-ad-slot],
      .jw-ad, .jw-ad-label, .vjs-ad-playing, .vjs-ima, .ima-ad-container, .plyr__ads,
      [class*="ad-banner"], [id*="ad-banner"], [class*="ad-wrapper"], [id*="ad-wrapper"],
      [class*="ads-container"], [id*="ads-container"],
      a[target="_blank"][style*="position: fixed"], a[target="_blank"][style*="position: absolute"] {
        display: none !important;
        pointer-events: none !important;
        visibility: hidden !important;
      }
    `;
    (document.head || document.documentElement)?.appendChild(style);
  };
  if (document.head || document.documentElement) injectStyle();
  else document.addEventListener("DOMContentLoaded", injectStyle, { once: true });

  const hideIfAdOverlay = (el) => {
    if (!(el instanceof Element)) return false;
    if (el.tagName === "IFRAME" && el.parentElement === document.documentElement) {
      el.remove();
      return true;
    }
    if (el.closest("video, button, [role='button'], input, select, .vjs-control, .plyr__control, .jw-controlbar")) {
      return false;
    }
    if (el.querySelector && el.querySelector("video")) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const cs = getComputedStyle(el);
    const z = Number(cs.zIndex || 0);
    // Invisible click-jacking shield over the player
    if (
      rect.width > vw * 0.55 &&
      rect.height > vh * 0.55 &&
      (cs.opacity === "0" || cs.backgroundColor === "rgba(0, 0, 0, 0)") &&
      z > 10
    ) {
      el.style.setProperty("display", "none", "important");
      el.style.setProperty("pointer-events", "none", "important");
      return true;
    }
    // Floating Social Bar / In-Page Push notification cards mounted at max-int z-index
    if (cs.position === "fixed" && z >= 2147483000) {
      const isFullscreenPlayerIframe =
        el.tagName === "IFRAME" &&
        rect.width >= vw * 0.85 &&
        rect.height >= vh * 0.85 &&
        Boolean(el.getAttribute("src")) &&
        !String(el.getAttribute("src")).startsWith("about:") &&
        !isAdUrl(el.getAttribute("src") || "");
      const isFloatingBox = rect.width < vw * 0.85 || rect.height < vh * 0.85;
      const isBlankIframe =
        el.tagName === "IFRAME" &&
        (!el.getAttribute("src") || String(el.getAttribute("src")).startsWith("about:") || el.hasAttribute("srcdoc"));
      if (!isFullscreenPlayerIframe && (isFloatingBox || isBlankIframe)) {
        el.style.setProperty("display", "none", "important");
        el.style.setProperty("pointer-events", "none", "important");
        el.remove();
        return true;
      }
    }
    return false;
  };

  // Neutralize invisible full-viewport click-jacking overlays and external ad links
  const guardClick = (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const anchor = target.closest("a[href]");
    if (anchor) {
      const href = anchor.getAttribute("href") || "";
      if (isBlockedTarget(anchor.target) || isAdUrl(href)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }

    if (hideIfAdOverlay(target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  for (const evt of ["click", "auxclick", "pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"]) {
    window.addEventListener(evt, guardClick, true);
  }

  // Auto-skip video ads and strip dynamically injected ad nodes/overlays
  const SKIP_SELECTOR = ".ytp-ad-skip-button, .ytp-skip-ad-button, .vjs-skip-ad, [class*='skip-ad'], [id*='skip-ad']";
  try {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (isAdElement(node)) {
            node.remove();
            continue;
          }
          if (hideIfAdOverlay(node)) continue;
          if (node.parentElement === document.body || node.parentElement === document.documentElement) {
            setTimeout(() => hideIfAdOverlay(node), 150);
          }
          const skipBtn = node.matches(SKIP_SELECTOR) ? node : node.querySelector(SKIP_SELECTOR);
          if (skipBtn instanceof HTMLElement) skipBtn.click();
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } catch {}
})();
"#;

struct AdblockState {
    enabled: Arc<AtomicBool>,
    blocked_count: Arc<AtomicU64>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AdblockStats {
    enabled: bool,
    blocked_count: u64,
}

fn is_hex_str(s: &str, expected_len: usize) -> bool {
    s.len() == expected_len && s.bytes().all(|b| b.is_ascii_hexdigit())
}

// Matches rotating-domain ad loader paths (Adsterra Social Bar, Popunder, Monetag)
fn is_ad_loader_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if lower == "/pfe/current/tag.min.js" {
        return true;
    }
    let trimmed = lower.trim_start_matches('/');
    let mut parts = trimmed.split('/');
    let Some(first) = parts.next() else {
        return false;
    };
    let Some(second) = parts.next() else {
        return false;
    };
    match (parts.next(), parts.next(), parts.next()) {
        (None, None, None) => {
            // /<1-2 digits>/<32-hex>[.js]
            if (1..=2).contains(&first.len()) && first.bytes().all(|b| b.is_ascii_digit()) {
                let stem = second.strip_suffix(".js").unwrap_or(second);
                if is_hex_str(stem, 32) {
                    return true;
                }
            }
            // /<32-hex>/invoke.js
            if is_hex_str(first, 32) && second == "invoke.js" {
                return true;
            }
            // /400/<zoneId> or /401/<zoneId>
            if (first == "400" || first == "401")
                && !second.is_empty()
                && second.bytes().all(|b| b.is_ascii_digit())
            {
                return true;
            }
            // /pixel/ase, /pixel/sbe, /pixel/sbs
            first == "pixel" && matches!(second, "ase" | "sbe" | "sbs")
        }
        (Some(third), Some(fourth), None) => {
            // /<2-hex>/<2-hex>/<2-hex>/<32-hex>.js
            is_hex_str(first, 2)
                && is_hex_str(second, 2)
                && is_hex_str(third, 2)
                && fourth
                    .strip_suffix(".js")
                    .is_some_and(|stem| is_hex_str(stem, 32))
        }
        _ => false,
    }
}

fn is_vast_url(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("vast") || lower.contains("vmap") || lower.contains("vpaid")
}

fn is_ad_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with("blob:") || trimmed.starts_with("data:") {
        return false;
    }
    let Ok(parsed) = Url::parse(trimmed) else {
        return false;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return false;
    }
    if let Some(host) = parsed.host_str() {
        let lower = host.to_ascii_lowercase();
        let clean = lower.trim_end_matches('.');
        if SAFE_HOSTS.contains(&clean) {
            return false;
        }
        if AD_DOMAIN_SUFFIXES
            .iter()
            .any(|suffix| clean == *suffix || clean.ends_with(&format!(".{suffix}")))
        {
            return true;
        }
    }
    if is_ad_loader_path(parsed.path()) {
        return true;
    }
    let path_and_query = format!(
        "{}{}",
        parsed.path().to_ascii_lowercase(),
        parsed
            .query()
            .map(|q| format!("?{}", q.to_ascii_lowercase()))
            .unwrap_or_default()
    );
    AD_PATH_MARKERS
        .iter()
        .any(|marker| path_and_query.contains(marker))
}

/// Sends media the player loaded to the frontend, with the headers its CDN expects.
#[cfg(windows)]
fn emit_captured_media(
    app: &tauri::AppHandle,
    request: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2WebResourceRequest,
    uri: &str,
    kind: &str,
) {
    use tauri::Emitter;
    use webview2_com::take_pwstr;
    use windows_core::{HSTRING, PWSTR};

    let headers = unsafe { request.Headers() }.ok();
    let header = |name: &str| -> Option<String> {
        let mut value = PWSTR::null();
        unsafe { headers.as_ref()?.GetHeader(&HSTRING::from(name), &mut value) }.ok()?;
        Some(take_pwstr(value)).filter(|value| !value.is_empty())
    };
    let captured: HashMap<&str, String> = ["Referer", "Origin", "User-Agent"]
        .into_iter()
        .filter_map(|name| Some((name, header(name)?)))
        .collect();
    let _ = app.emit(
        "media-captured",
        serde_json::json!({ "url": uri, "kind": kind, "headers": captured }),
    );
}

#[cfg(windows)]
fn install_webview2_adblock(
    window: &tauri::WebviewWindow,
    app: tauri::AppHandle,
    enabled: Arc<AtomicBool>,
    blocked_count: Arc<AtomicU64>,
) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL, ICoreWebView2_2, ICoreWebView2_22,
    };
    use webview2_com::{
        take_pwstr, WebResourceRequestedEventHandler, WebResourceResponseReceivedEventHandler,
    };
    use windows::Win32::UI::Shell::SHCreateMemStream;
    use windows_core::{Interface, HSTRING, PWSTR};

    let _ = window.with_webview(move |platform_webview| unsafe {
        let env = platform_webview.environment();
        let Ok(webview) = platform_webview.controller().CoreWebView2() else {
            return;
        };

        // Streams served from URLs without a media extension are only recognizable by Content-Type.
        if let Ok(webview_2) = webview.cast::<ICoreWebView2_2>() {
            let app = app.clone();
            let mut response_token = 0i64;
            let _ = webview_2.add_WebResourceResponseReceived(
                &WebResourceResponseReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let request = args.Request()?;
                    let mut uri_ptr = PWSTR::null();
                    request.Uri(&mut uri_ptr)?;
                    let uri = take_pwstr(uri_ptr);
                    let mut type_ptr = PWSTR::null();
                    let content_type = args
                        .Response()?
                        .Headers()?
                        .GetHeader(&HSTRING::from("Content-Type"), &mut type_ptr)
                        .map(|_| take_pwstr(type_ptr))
                        .unwrap_or_default();
                    let kind = downloads::capture_kind_from_type(&uri, &content_type);
                    // shortcut: debug-only diagnostics for issue #25, remove once capture is confirmed fixed.
                    if cfg!(debug_assertions)
                        && !["image/", "font/", "text/css", "javascript", "text/html", "json"]
                            .iter()
                            .any(|skip| content_type.contains(skip))
                    {
                        eprintln!("[capture] response {content_type:?} -> {kind:?} {uri}");
                    }
                    if let Some(kind) = kind {
                        emit_captured_media(&app, &request, &uri, kind);
                    } else if downloads::is_playback_traffic(&uri, &content_type) {
                        let _ = tauri::Emitter::emit(&app, "media-playing", ());
                    }
                    Ok(())
                })),
                &mut response_token,
            );
        }

        for pattern in ["http://*", "https://*"] {
            let filter = HSTRING::from(pattern);
            match webview.cast::<ICoreWebView2_22>() {
                Ok(webview_22) => {
                    let _ = webview_22.AddWebResourceRequestedFilterWithRequestSourceKinds(
                        &filter,
                        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
                    );
                }
                Err(_) => {
                    // Without request source kinds the filter may miss iframe requests, where embeds load media.
                    if cfg!(debug_assertions) {
                        eprintln!("[capture] ICoreWebView2_22 unavailable: iframe requests may be missed");
                    }
                    let _ = webview.AddWebResourceRequestedFilter(
                        &filter,
                        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                    );
                }
            }
        }

        let mut token = 0i64;
        let _ = webview.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let request = args.Request()?;
                let mut uri_ptr = PWSTR::null();
                request.Uri(&mut uri_ptr)?;
                let uri = take_pwstr(uri_ptr);

                // Report playable media so the player can offer a native download.
                if let Some(kind) = downloads::capture_kind(&uri) {
                    if cfg!(debug_assertions) {
                        eprintln!("[capture] request -> {kind} {uri}");
                    }
                    emit_captured_media(&app, &request, &uri, kind);
                }

                if !enabled.load(Ordering::Relaxed) {
                    return Ok(());
                }

                if !is_ad_url(&uri) {
                    return Ok(());
                }

                blocked_count.fetch_add(1, Ordering::Relaxed);
                let mut ctx = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
                let _ = args.ResourceContext(&mut ctx);

                // Return 200 empty JS/HTML for blocked scripts/ad-iframes so loaders do not
                // trigger onerror fallback chains to secondary rotating ad domains.
                let response = if is_vast_url(&uri) {
                    let body = b"<VAST version=\"3.0\"></VAST>";
                    let stream = SHCreateMemStream(Some(body));
                    env.CreateWebResourceResponse(
                        stream.as_ref(),
                        200,
                        &HSTRING::from("OK"),
                        &HSTRING::from(
                            "Content-Type: application/xml\r\nAccess-Control-Allow-Origin: *",
                        ),
                    )?
                } else if ctx == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT {
                    let body = b"/* blocked */";
                    let stream = SHCreateMemStream(Some(body));
                    env.CreateWebResourceResponse(
                        stream.as_ref(),
                        200,
                        &HSTRING::from("OK"),
                        &HSTRING::from(
                            "Content-Type: application/javascript\r\nAccess-Control-Allow-Origin: *",
                        ),
                    )?
                } else if ctx == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT {
                    let stream = SHCreateMemStream(Some(b""));
                    env.CreateWebResourceResponse(
                        stream.as_ref(),
                        200,
                        &HSTRING::from("OK"),
                        &HSTRING::from("Content-Type: text/html"),
                    )?
                } else {
                    env.CreateWebResourceResponse(
                        None,
                        403,
                        &HSTRING::from("Blocked"),
                        &HSTRING::from("Access-Control-Allow-Origin: *"),
                    )?
                };

                args.SetResponse(&response)?;
                Ok(())
            })),
            &mut token,
        );
    });
}

fn http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(Policy::limited(5))
            .build()
            .expect("failed to build reqwest client")
    })
}

fn validate_proxy_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|_| "Invalid proxy URL".to_string())?;
    match parsed.scheme() {
        "http" | "https" if parsed.has_host() => Ok(parsed),
        _ => Err("Proxy only allows http:// and https:// URLs".to_string()),
    }
}

fn build_header_map(headers: Option<HashMap<String, String>>) -> Result<HeaderMap, String> {
    let mut map = HeaderMap::new();
    map.insert(USER_AGENT, HeaderValue::from_static(DEFAULT_USER_AGENT));

    if let Some(entries) = headers {
        for (k, v) in entries {
            let lower = k.trim().to_ascii_lowercase();
            if lower.is_empty() || lower == "host" || lower == "content-length" {
                continue;
            }
            let name = HeaderName::from_bytes(lower.as_bytes())
                .map_err(|_| format!("Invalid header name: {k}"))?;
            let value = HeaderValue::from_str(v.trim())
                .map_err(|_| format!("Invalid header value for {k}"))?;
            map.insert(name, value);
        }
    }
    Ok(map)
}

async fn fetch_proxy_raw(
    url: &str,
    headers: Option<HashMap<String, String>>,
    adblock: &AdblockState,
) -> Result<Vec<u8>, String> {
    if adblock.enabled.load(Ordering::Relaxed) && is_ad_url(url) {
        adblock.blocked_count.fetch_add(1, Ordering::Relaxed);
        return Err("Blocked by built-in adblocker".to_string());
    }
    let parsed = validate_proxy_url(url)?;
    let header_map = build_header_map(headers)?;

    let mut res = http_client()
        .get(parsed)
        .headers(header_map)
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("Upstream returned HTTP {}", res.status().as_u16()));
    }

    if let Some(len) = res.content_length() {
        if len as usize > MAX_PROXY_BYTES {
            return Err("Response exceeds 50 MB proxy limit".to_string());
        }
    }

    let mut buf = Vec::new();
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|e| format!("Failed reading stream: {e}"))?
    {
        if buf.len().saturating_add(chunk.len()) > MAX_PROXY_BYTES {
            return Err("Response exceeds 50 MB proxy limit".to_string());
        }
        buf.extend_from_slice(&chunk);
    }

    Ok(buf)
}

#[tauri::command]
async fn proxy_fetch_bytes(
    url: String,
    headers: Option<HashMap<String, String>>,
    adblock: tauri::State<'_, AdblockState>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = fetch_proxy_raw(&url, headers, &adblock).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn proxy_fetch_text(
    url: String,
    headers: Option<HashMap<String, String>>,
    adblock: tauri::State<'_, AdblockState>,
) -> Result<String, String> {
    let bytes = fetch_proxy_raw(&url, headers, &adblock).await?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[tauri::command]
fn set_adblock_enabled(enabled: bool, adblock: tauri::State<'_, AdblockState>) {
    adblock.enabled.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn get_adblock_stats(adblock: tauri::State<'_, AdblockState>) -> AdblockStats {
    AdblockStats {
        enabled: adblock.enabled.load(Ordering::Relaxed),
        blocked_count: adblock.blocked_count.load(Ordering::Relaxed),
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ProbeResult {
    ok: bool,
    status: u16,
    latency_ms: u64,
    verified: bool,
    has_player: bool,
    challenged: bool,
}

#[derive(Debug, PartialEq, Eq)]
struct HtmlHealth {
    ok: bool,
    verified: bool,
    has_player: bool,
    challenged: bool,
}

fn extract_visible_text(html_lower: &str) -> String {
    let bytes = html_lower.as_bytes();
    let mut out = String::with_capacity(html_lower.len().min(4096));
    let mut i = 0;
    let mut last_space = true;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            let rest = &html_lower[i..];
            if rest.starts_with("<script") {
                if let Some(end) = rest.find("</script>") {
                    i += end + "</script>".len();
                    continue;
                }
                break;
            }
            if rest.starts_with("<style") {
                if let Some(end) = rest.find("</style>") {
                    i += end + "</style>".len();
                    continue;
                }
                break;
            }
            if let Some(end) = rest.find('>') {
                i += end + 1;
                if !last_space {
                    out.push(' ');
                    last_space = true;
                }
                continue;
            }
            break;
        }
        let ch = html_lower[i..].chars().next().unwrap_or(' ');
        i += ch.len_utf8();
        if ch.is_whitespace() {
            if !last_space {
                out.push(' ');
                last_space = true;
            }
        } else {
            out.push(ch);
            last_space = false;
        }
    }
    out
}

fn html_contains_title(html_lower: &str, title: &str) -> bool {
    let needle = title.trim().to_ascii_lowercase();
    if needle.len() < 3 {
        return false;
    }
    if html_lower.contains(&needle) {
        return true;
    }
    // Handle HTML-escaped '&' or apostrophes in titles (e.g. "Ocean's Eleven", "Fast & Furious")
    if needle.contains('&') || needle.contains('\'') {
        let unescaped = html_lower
            .replace("&amp;", "&")
            .replace("&#39;", "'")
            .replace("&#x27;", "'")
            .replace("&apos;", "'");
        return unescaped.contains(&needle);
    }
    false
}

fn evaluate_probe_html(html: &str, title: Option<&str>) -> HtmlHealth {
    if html.trim().len() < 100 {
        return HtmlHealth {
            ok: false,
            verified: false,
            has_player: false,
            challenged: false,
        };
    }

    let html_lower = html.to_ascii_lowercase();
    let visible = extract_visible_text(&html_lower);

    const CHALLENGE_MARKERS: &[&str] = &[
        "just a moment...",
        "checking your browser",
        "attention required! | cloudflare",
        "enable javascript and cookies to continue",
        "verify you are human",
    ];
    if CHALLENGE_MARKERS.iter().any(|m| visible.contains(m))
        || html_lower.contains("cf-browser-verification")
    {
        return HtmlHealth {
            ok: false,
            verified: false,
            has_player: false,
            challenged: true,
        };
    }

    const DEAD_MARKERS: &[&str] = &[
        "this domain is for sale",
        "domain is for sale",
        "buy this domain",
        "domain is parked",
        "sedoparking",
        "hugedomains",
        "movie not found",
        "media not found",
        "video not found",
        "file not found",
        "no media found",
        "no sources found",
        "this video is unavailable",
        "media is unavailable",
        "content is unavailable",
        "video has been removed",
        "file was deleted",
        "404 not found",
        "error 404",
        "page not found",
        "nothing was found",
        "sorry, we couldn't find",
        "access denied",
    ];
    if DEAD_MARKERS.iter().any(|m| visible.contains(m)) {
        return HtmlHealth {
            ok: false,
            verified: false,
            has_player: false,
            challenged: false,
        };
    }

    const PLAYER_MARKERS: &[&str] = &[
        "<video",
        "<iframe",
        "jwplayer",
        "hls.js",
        "vidstack",
        "plyr",
        "vplayer",
        "videojs",
        "video-js",
        "artplayer",
        "clappr",
        "shaka-player",
        "dash.js",
    ];
    let has_player = PLAYER_MARKERS.iter().any(|m| html_lower.contains(m));
    let matches_title = title.is_some_and(|t| html_contains_title(&html_lower, t));

    HtmlHealth {
        ok: true,
        verified: has_player && matches_title,
        has_player,
        challenged: false,
    }
}

#[tauri::command]
async fn probe_url(
    url: String,
    headers: Option<HashMap<String, String>>,
    timeout_ms: Option<u64>,
    title: Option<String>,
    adblock: tauri::State<'_, AdblockState>,
) -> Result<ProbeResult, String> {
    if adblock.enabled.load(Ordering::Relaxed) && is_ad_url(&url) {
        adblock.blocked_count.fetch_add(1, Ordering::Relaxed);
        return Ok(ProbeResult {
            ok: false,
            status: 0,
            latency_ms: 0,
            verified: false,
            has_player: false,
            challenged: false,
        });
    }
    let parsed = validate_proxy_url(&url)?;
    let mut header_map = build_header_map(headers)?;
    header_map.insert(USER_AGENT, HeaderValue::from_static(PROBE_USER_AGENT));
    header_map
        .entry(HeaderName::from_static("accept"))
        .or_insert(HeaderValue::from_static(
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ));
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(3000).clamp(500, 10000));
    let started = std::time::Instant::now();

    match http_client()
        .get(parsed)
        .headers(header_map)
        .timeout(timeout)
        .send()
        .await
    {
        Ok(mut res) => {
            let status = res.status().as_u16();
            if !(200..400).contains(&status) {
                return Ok(ProbeResult {
                    ok: false,
                    status,
                    latency_ms: started.elapsed().as_millis() as u64,
                    verified: false,
                    has_player: false,
                    challenged: status == 403 || status == 429,
                });
            }

            if adblock.enabled.load(Ordering::Relaxed) && is_ad_url(res.url().as_str()) {
                return Ok(ProbeResult {
                    ok: false,
                    status,
                    latency_ms: started.elapsed().as_millis() as u64,
                    verified: false,
                    has_player: false,
                    challenged: false,
                });
            }

            let content_type = res
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_ascii_lowercase();

            // Direct media streams do not need HTML body inspection
            if content_type.starts_with("video/") || content_type.contains("octet-stream") {
                return Ok(ProbeResult {
                    ok: true,
                    status,
                    latency_ms: started.elapsed().as_millis() as u64,
                    verified: true,
                    has_player: true,
                    challenged: false,
                });
            }

            let mut buf = Vec::new();
            while buf.len() < MAX_PROBE_BYTES {
                match res.chunk().await {
                    Ok(Some(chunk)) => {
                        let remaining = MAX_PROBE_BYTES - buf.len();
                        buf.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
                    }
                    _ => break,
                }
            }

            let latency_ms = started.elapsed().as_millis() as u64;
            let body = String::from_utf8_lossy(&buf);

            if content_type.contains("mpegurl") || body.trim_start().starts_with("#EXTM3U") {
                let valid_hls = body.contains("#EXTM3U");
                return Ok(ProbeResult {
                    ok: valid_hls,
                    status,
                    latency_ms,
                    verified: valid_hls,
                    has_player: valid_hls,
                    challenged: false,
                });
            }

            let health = evaluate_probe_html(&body, title.as_deref());
            Ok(ProbeResult {
                ok: health.ok,
                status,
                latency_ms,
                verified: health.verified,
                has_player: health.has_player,
                challenged: health.challenged,
            })
        }
        Err(_) => Ok(ProbeResult {
            ok: false,
            status: 0,
            latency_ms: started.elapsed().as_millis() as u64,
            verified: false,
            has_player: false,
            challenged: false,
        }),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let adblock_enabled = Arc::new(AtomicBool::new(true));
    let blocked_count = Arc::new(AtomicU64::new(0));

    let state = AdblockState {
        enabled: Arc::clone(&adblock_enabled),
        blocked_count: Arc::clone(&blocked_count),
    };

    let builder = tauri::Builder::default()
        .manage(state)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    builder
        .setup(move |app| {
            app.manage(downloads::Downloads::load(app.handle())?);
            if let Some(win_cfg) = app.config().app.windows.first().cloned() {
                let enabled_popup = Arc::clone(&adblock_enabled);
                let count_popup = Arc::clone(&blocked_count);
                let enabled_nav = Arc::clone(&adblock_enabled);
                let count_nav = Arc::clone(&blocked_count);

                let enabled_res = Arc::clone(&adblock_enabled);
                let count_res = Arc::clone(&blocked_count);

                let window = WebviewWindowBuilder::from_config(app.handle(), &win_cfg)?
                    .initialization_script_for_all_frames(ADBLOCK_INIT_SCRIPT)
                    .on_new_window(move |_url, _features| {
                        if enabled_popup.load(Ordering::Relaxed) {
                            count_popup.fetch_add(1, Ordering::Relaxed);
                            NewWindowResponse::Deny
                        } else {
                            NewWindowResponse::Allow
                        }
                    })
                    .on_navigation(move |url| {
                        if enabled_nav.load(Ordering::Relaxed) && is_ad_url(url.as_str()) {
                            count_nav.fetch_add(1, Ordering::Relaxed);
                            false
                        } else {
                            true
                        }
                    })
                    .build()?;

                #[cfg(windows)]
                install_webview2_adblock(&window, app.handle().clone(), enabled_res, count_res);
                #[cfg(not(windows))]
                let _ = (&window, enabled_res, count_res);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && tray::hide_if_downloading(window)
            {
                api.prevent_close();
            }
            #[cfg(not(desktop))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            proxy_fetch_bytes,
            proxy_fetch_text,
            probe_url,
            set_adblock_enabled,
            get_adblock_stats,
            downloads::list_downloads,
            downloads::download_folder,
            downloads::set_download_folder,
            downloads::probe_stream,
            downloads::start_download,
            downloads::pause_download,
            downloads::resume_download,
            downloads::remove_download,
            downloads::offline_media,
            downloads::finish_conversion
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_http_proxy_urls() {
        assert!(validate_proxy_url("file:///etc/passwd").is_err());
        assert!(validate_proxy_url("javascript:alert(1)").is_err());
        assert!(validate_proxy_url("not-a-url").is_err());
        assert!(validate_proxy_url("https://example.com/master.m3u8").is_ok());
        assert!(validate_proxy_url("http://192.168.1.5:8096/Items").is_ok());
    }

    #[test]
    fn sanitizes_headers_and_preserves_referer() {
        let mut raw = HashMap::new();
        raw.insert("Referer".to_string(), "https://player.example".to_string());
        raw.insert("Host".to_string(), "spoofed.example".to_string());

        let map = build_header_map(Some(raw)).expect("valid headers");
        assert_eq!(map.get("referer").unwrap(), "https://player.example");
        assert!(map.get("host").is_none());
        assert!(map.get(USER_AGENT).is_some());
    }

    #[test]
    fn detects_ad_urls_and_allows_video_cdns() {
        assert!(is_ad_url("https://pubads.g.doubleclick.net/gampad/ads"));
        assert!(is_ad_url("https://cdn.popads.net/pop.js"));
        assert!(is_ad_url("https://cdn.exosrv.com/popunder.js"));
        assert!(is_ad_url("https://example.com/preroll/ad1.ts"));
        assert!(is_ad_url("https://player.example.com/vast?id=42"));
        assert!(is_ad_url("https://createlouisville.org/14/ca0843f2a5e7d293c826930890ccf5f5"));
        assert!(is_ad_url("https://tagivi.com/1/f26b4660b362dbe0d52e7283b814ea87"));
        assert!(is_ad_url("https://unknown-rotator.example/14/0123456789abcdef0123456789abcdef"));
        assert!(is_ad_url("https://unknown-rotator.example/ab/cd/ef/0123456789abcdef0123456789abcdef.js"));
        assert!(is_ad_url("https://unknown-rotator.example/0123456789abcdef0123456789abcdef/invoke.js"));
        assert!(is_ad_url("https://unknown-rotator.example/sbar.json?key=abc"));
        assert!(is_ad_url("https://unknown-rotator.example/pixel/sbe?t=1"));
        assert!(is_ad_url("https://a.cineflix.st/js/pa-YfhvAp4Y0BV8sK6K2mYZX.js"));
        assert!(!is_ad_url("https://vidfast.vc/movie/550"));
        assert!(!is_ad_url("https://vidlink.pro/script.js"));
        assert!(!is_ad_url("https://api.themoviedb.org/3/movie/550"));
        assert!(!is_ad_url("http://localhost:1420/watch?type=movie&id=550"));
        assert!(!is_ad_url("https://d1234.cloudfront.net/hls/movie/seg-1.ts"));
        assert!(!is_ad_url("blob:https://moviebai.app/abc"));
    }

    #[test]
    fn evaluates_embed_health_and_rejects_parked_and_soft_404_pages() {
        let parked = "<html><body><div class=\"card\"><h1>This domain is for sale</h1><p>Contact the owner to buy this domain today.</p></div></body></html>";
        let res = evaluate_probe_html(parked, Some("Fight Club"));
        assert!(!res.ok);
        assert!(!res.challenged);

        let soft_404 = "<html><head><title>404 Not Found</title></head><body><h1>Movie not found</h1><p>The requested title is unavailable.</p></body></html>";
        assert!(!evaluate_probe_html(soft_404, Some("Fight Club")).ok);

        let challenge = "<html><head><title>Just a moment...</title></head><body><p>Checking your browser before accessing the player...</p></body></html>";
        let chal = evaluate_probe_html(challenge, Some("Fight Club"));
        assert!(!chal.ok);
        assert!(chal.challenged);

        // Script-only fake 404 string (like VidAPI's top-frame guard) must not fail a real player
        let vidapi_style = "<html><head><title>VidAPI - Fight Club</title><script>if(window!==window.top)return;var t='404 — Page Not Found';</script></head><body><iframe src='https://stream.example/e/550'></iframe></body></html>";
        let verified = evaluate_probe_html(vidapi_style, Some("Fight Club"));
        assert!(verified.ok);
        assert!(verified.has_player);
        assert!(verified.verified);

        let shell = "<html><head><title>Generic Shell</title></head><body><div id='root'>Loading application shell for streaming...</div></body></html>";
        let shell_res = evaluate_probe_html(shell, Some("Fight Club"));
        assert!(shell_res.ok);
        assert!(!shell_res.has_player);
        assert!(!shell_res.verified);
    }
}
