import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../../src-tauri/src/embed-status.js", import.meta.url), "utf8");

function player() {
  const messages: string[] = [];
  const parent = { postMessage: (data: { type: string }) => messages.push(data.type) };
  const body = { innerText: "" };
  const video = { clientWidth: 640, clientHeight: 360, readyState: 0, error: null as { code: number } | null };
  let tick = () => {};
  runInNewContext(script, {
    window: { top: parent, parent },
    location: { protocol: "https:" },
    document: { body, querySelectorAll: () => [video], addEventListener() {} },
    setInterval(callback: () => void) { tick = callback; },
    clearInterval() { tick = () => {}; },
  });
  return { video, messages, check(text: string) { body.innerText = text; tick(); } };
}

it("reports a persistent missing video once, even after a successful page load", () => {
  for (const text of ["Video not available", "404\nNot Found", "Error: Failed to fetch", "Content unavailable"]) {
    const p = player();
    p.check(text);
    assert.deepEqual(p.messages, []);
    p.check(text);
    p.check(text);
    assert.deepEqual(p.messages, ["EMBED_PLAYBACK_FAILED"]);
  }
});

it("leaves click-to-play, transient failures and buffered video alone", () => {
  const p = player();
  p.check("Video unavailable");
  p.check("Click to play");
  p.check("Click to play");
  p.video.readyState = 3;
  p.check("Video unavailable");
  p.check("Video unavailable");
  assert.deepEqual(p.messages, []);
  p.video.error = { code: 4 };
  p.check("");
  p.check("");
  assert.deepEqual(p.messages, ["EMBED_PLAYBACK_FAILED"]);
});
