// Tauri runs this inside the player. A successful iframe load can still show a missing episode.
(() => {
  if (window === window.top || window.parent !== window.top || location.protocol !== "https:") return;

  const errors = [
    /\b(video|episode|file|stream|source|content|media|movie|title|player) (is |was )?(currently )?(not available|not found|unavailable|removed|deleted|cannot be played|could not be loaded)\b/i,
    /\bno (playable |video )?(sources?|streams?|servers?|videos?) (found|available)\b/i,
    /\b(error: failed to fetch|error code: 404|404 not found|we can't find the file|stream-source-unavailable)\b/i,
  ];
  let pending = false;
  let timer;

  function check() {
    const videos = [...document.querySelectorAll("video")].filter(v => v.clientWidth && v.clientHeight);
    if (videos.some(v => !v.error && v.readyState >= 2)) {
      pending = false;
      return;
    }
    const text = document.body?.innerText.trim().replace(/\s+/g, " ") ?? "";
    const failed = videos.some(v => v.error && v.error.code !== 1) ||
      (text.length < 1000 && errors.some(pattern => pattern.test(text)));
    // Give the provider time to recover from a transient media error.
    if (failed && pending) {
      clearInterval(timer);
      window.parent.postMessage({ type: "EMBED_PLAYBACK_FAILED" }, "*");
    }
    pending = failed;
  }

  function monitor() {
    clearInterval(timer);
    pending = false;
    timer = setInterval(check, 1500);
  }
  document.addEventListener("playing", (event) => {
    if (event.target instanceof HTMLVideoElement && event.target.clientWidth) {
      clearInterval(timer);
      window.parent.postMessage({ type: "EMBED_PLAYING" }, "*");
    }
  }, true);
  document.addEventListener("error", (event) => {
    if (event.target instanceof HTMLVideoElement) monitor();
  }, true);
  monitor();
})();
