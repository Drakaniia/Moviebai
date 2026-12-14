import Peer, { type DataConnection } from "peerjs";
import { CHAT_MAX, isMsg, type Msg } from "./watch-party-msg";

const ID_PREFIX = "moviebai-wp-";
// Ignore local media events this long after applying a remote one, to avoid echo loops.
const SUPPRESS_MS = 600;
// Skip a seek when already within this many seconds of the target.
const DRIFT_S = 1.5;

function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => alphabet[b % alphabet.length]).join("");
}

/** Host-relayed watch party: every peer's play/pause/seek is applied to all others. */
class WatchParty {
  code = $state("");
  role = $state<"host" | "guest" | null>(null);
  peers = $state(0);
  error = $state("");
  /** Set on a guest when the host is on a different page; the UI navigates there. */
  redirect = $state<string | null>(null);
  chat = $state<{ mine: boolean; text: string }[]>([]);

  private peer: Peer | null = null;
  private conns: DataConnection[] = [];
  private video: HTMLVideoElement | null = null;
  private suppressUntil = 0;
  private pending: { t: number; playing: boolean } | null = null;

  host() {
    this.start(makeCode(), "host");
  }

  join(code: string) {
    this.start(code.trim().toUpperCase(), "guest");
  }

  leave() {
    this.peer?.destroy();
    this.peer = null;
    this.conns = [];
    this.pending = null;
    this.code = "";
    this.role = null;
    this.peers = 0;
    this.redirect = null;
    this.chat = [];
  }

  say(text: string) {
    const msg = { k: "chat" as const, text: text.trim().slice(0, CHAT_MAX) };
    if (!this.role || !isMsg(msg)) return;
    this.broadcast(msg);
    this.pushChat(true, msg.text);
  }

  private pushChat(mine: boolean, text: string) {
    // Keep the log bounded; old lines are not needed.
    this.chat = [...this.chat.slice(-99), { mine, text }];
  }

  /** Notify connected guests when the host opens a new page/episode (including embeds). */
  syncPage() {
    const sync = this.syncMsg();
    if (sync) this.broadcast(sync);
  }

  /** Bind the active <video>. Returns a detach function. */
  attach(video: HTMLVideoElement) {
    this.video = video;
    const send = (k: "play" | "pause" | "seek") => () => {
      if (Date.now() < this.suppressUntil) return;
      this.broadcast({ k, t: video.currentTime });
    };
    const onPlay = send("play");
    const onPause = send("pause");
    const onSeeked = send("seek");
    const onMeta = () => this.applyPending();
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("loadedmetadata", onMeta);
    this.applyPending();
    // Host switched video (new episode/page): pull guests along.
    const sync = this.syncMsg();
    if (sync) this.broadcast(sync);
    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("loadedmetadata", onMeta);
      if (this.video === video) this.video = null;
    };
  }

  private start(code: string, role: "host" | "guest") {
    this.leave();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      this.error = "Room code must be 6 letters/digits.";
      return;
    }
    this.error = "";
    this.code = code;
    this.role = role;
    const peer = role === "host" ? new Peer(ID_PREFIX + code) : new Peer();
    this.peer = peer;
    peer.on("error", (err) => {
      this.error = err.type === "peer-unavailable" ? "Room not found." : `Party error: ${err.type}`;
      if (role === "guest" || err.type === "unavailable-id") this.leave();
    });
    // Lost the signaling server: existing links survive, but new joins would fail silently.
    peer.on("disconnected", () => {
      if (!peer.destroyed) peer.reconnect();
    });
    if (role === "host") {
      peer.on("connection", (conn) => this.addConn(conn));
    } else {
      peer.on("open", () => this.addConn(peer.connect(ID_PREFIX + code, { reliable: true })));
    }
  }

  private addConn(conn: DataConnection) {
    conn.on("open", () => {
      this.conns.push(conn);
      this.peers = this.conns.length;
      const sync = this.syncMsg();
      if (sync) conn.send(sync);
    });
    conn.on("data", (data) => {
      // Trust boundary: peers can send anything.
      if (isMsg(data)) this.receive(data, conn);
    });
    conn.on("close", () => {
      this.conns = this.conns.filter((c) => c !== conn);
      this.peers = this.conns.length;
      if (this.role === "guest") this.leave();
    });
  }

  private syncMsg(): Msg | null {
    if (this.role !== "host") return null;
    const v = this.video;
    return {
      k: "sync",
      href: location.pathname + location.search,
      t: v ? v.currentTime : 0,
      playing: v ? !v.paused : false,
    };
  }

  private broadcast(msg: Msg, except?: DataConnection) {
    for (const c of this.conns) if (c !== except && c.open) c.send(msg);
  }

  private receive(msg: Msg, from: DataConnection) {
    // Host relays peer events to everyone else.
    if (this.role === "host" && msg.k !== "sync") this.broadcast(msg, from);
    if (msg.k === "chat") {
      this.pushChat(false, msg.text);
      return;
    }
    if (msg.k === "sync") {
      // Only the host may steer navigation; ignore syncs sent to the host.
      if (this.role !== "guest") return;
      this.pending = { t: msg.t, playing: msg.playing };
      if (msg.href !== location.pathname + location.search) this.redirect = msg.href;
      this.applyPending();
      return;
    }
    const v = this.video;
    if (!v) return;
    this.suppressUntil = Date.now() + SUPPRESS_MS;
    if (Math.abs(v.currentTime - msg.t) > DRIFT_S) v.currentTime = msg.t;
    if (msg.k === "play") void v.play().catch(() => {});
    else if (msg.k === "pause") v.pause();
  }

  private applyPending() {
    const v = this.video;
    if (!this.pending || !v || v.readyState < 1) return;
    const { t, playing } = this.pending;
    this.pending = null;
    this.suppressUntil = Date.now() + SUPPRESS_MS;
    v.currentTime = t;
    if (playing) void v.play().catch(() => {});
  }
}

export const watchParty = new WatchParty();
