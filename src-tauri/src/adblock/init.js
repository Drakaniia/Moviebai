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
