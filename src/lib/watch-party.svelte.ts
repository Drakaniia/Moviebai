import Peer, { type DataConnection } from "peerjs";
import { CHAT_MAX, HISTORY_MAX, MEMBERS_MAX, REACTIONS, cleanName, isMsg, type Member, type Msg } from "./watch-party-msg";

const ID_PREFIX = "moviebai-wp-";
const NAME_KEY = "moviebai.party.name.v1";
// Ignore local media events this long after applying a remote one, to avoid echo loops.
const SUPPRESS_MS = 600;
// Skip a seek when already within this many seconds of the target.
const DRIFT_S = 1.5;
const REACTION_MS = 2600;

function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => alphabet[b % alphabet.length]).join("");
}

function loadName() {
  try {
    const saved = cleanName(localStorage.getItem(NAME_KEY) ?? "");
    if (saved) return saved;
  } catch {}
  return `Guest ${makeCode().slice(0, 4)}`;
}

export type Line = { id: number; kind: "chat" | "system"; name: string; text: string; mine: boolean };
export type Reaction = { id: number; emoji: string; x: number };

/**
 * Host-relayed watch party. The host owns the member list, stamps sender names on chat,
 * and relays every peer's play/pause/seek to the others (unless playback is locked).
 */
class WatchParty {
  code = $state("");
  role = $state<"host" | "guest" | null>(null);
  error = $state("");
  /** Set on a guest when the host is on a different page; the UI navigates there. */
  redirect = $state<string | null>(null);
  name = $state(loadName());
  myId = $state("");
  hostId = $state("");
  members = $state<Member[]>([]);
  /** When true only the host can play/pause/seek. */
  locked = $state(false);
  chat = $state<Line[]>([]);
  reactions = $state<Reaction[]>([]);

  private peer: Peer | null = null;
  private conns: DataConnection[] = [];
  private video: HTMLVideoElement | null = null;
  private suppressUntil = 0;
  private pending: { t: number; playing: boolean } | null = null;
  private kicked = false;
  private seq = 0;

  host() {
    this.start(makeCode(), "host");
  }

  join(code: string) {
    this.start(code.trim().toUpperCase(), "guest");
  }

  leave() {
    const peer = this.peer;
    // Reset before destroy: destroy can fire close handlers synchronously.
    this.peer = null;
    this.conns = [];
    this.pending = null;
    this.code = "";
    this.role = null;
    this.redirect = null;
    this.myId = "";
    this.hostId = "";
    this.members = [];
    this.locked = false;
    this.chat = [];
    this.reactions = [];
    peer?.destroy();
  }

  say(text: string) {
    const t = text.trim().slice(0, CHAT_MAX);
    if (!this.role || !t) return;
    this.broadcast({ k: "chat", text: t, name: this.name });
    this.push("chat", this.name, t, true);
  }

  react(emoji: string) {
    if (!this.role || !REACTIONS.includes(emoji)) return;
    this.broadcast({ k: "react", emoji });
    this.float(emoji);
  }

  setName(raw: string) {
    const name = cleanName(raw);
    if (!name || name === this.name) return;
    this.name = name;
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch {}
    if (this.role === "host") this.setMembers(this.members.map((m) => (m.id === this.myId ? { ...m, name } : m)));
    else if (this.role === "guest") this.broadcast({ k: "hello", name });
  }

  setLocked(locked: boolean) {
    if (this.role !== "host") return;
    this.locked = locked;
    this.push("system", "", locked ? "Only the host can control playback now." : "Everyone can control playback now.");
    this.sendRoom();
  }

  kick(id: string) {
    if (this.role !== "host") return;
    const conn = this.conns.find((c) => c.peer === id);
    if (!conn) return;
    conn.send({ k: "kick" } satisfies Msg);
    // Give the kick message a moment to arrive before closing the link.
    setTimeout(() => conn.close(), 250);
    this.dropConn(conn);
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
      // Locked guests still send: the host answers with a sync that snaps them back.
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
    this.syncPage();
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
    this.kicked = false;
    this.code = code;
    this.role = role;
    const peer = role === "host" ? new Peer(ID_PREFIX + code) : new Peer();
    this.peer = peer;
    if (role === "host") {
      this.myId = this.hostId = ID_PREFIX + code;
      this.members = [{ id: this.myId, name: this.name }];
    }
    peer.on("error", (err) => {
      if (this.peer !== peer) return;
      this.error = err.type === "peer-unavailable" ? "Room not found. It may have ended." : `Party error: ${err.type}`;
      if (role === "guest" || err.type === "unavailable-id") this.leave();
    });
    // Lost the signaling server: existing links survive, but new joins would fail silently.
    peer.on("disconnected", () => {
      if (!peer.destroyed) peer.reconnect();
    });
    if (role === "host") {
      peer.on("connection", (conn) => this.addConn(conn, peer));
    } else {
      peer.on("open", (id) => {
        this.myId = id;
        this.addConn(peer.connect(ID_PREFIX + code, { reliable: true }), peer);
      });
    }
  }

  private addConn(conn: DataConnection, peer: Peer) {
    const live = () => this.peer === peer;
    conn.on("open", () => {
      if (!live()) return;
      this.conns.push(conn);
      if (this.role === "guest") {
        conn.send({ k: "hello", name: this.name } satisfies Msg);
        return;
      }
      const sync = this.syncMsg();
      if (sync) conn.send(sync);
      const lines = this.chat
        .filter((l) => l.kind === "chat")
        .slice(-HISTORY_MAX)
        .map(({ name, text }) => ({ name, text }));
      if (lines.length) conn.send({ k: "history", lines } satisfies Msg);
    });
    conn.on("data", (data) => {
      // Trust boundary: peers can send anything.
      if (live() && isMsg(data)) this.receive(data, conn);
    });
    conn.on("close", () => {
      if (!live()) return;
      if (this.role === "host") return this.dropConn(conn);
      this.error = this.kicked ? "The host removed you from the room." : "The host ended the room.";
      this.leave();
    });
  }

  private dropConn(conn: DataConnection) {
    this.conns = this.conns.filter((c) => c !== conn);
    if (this.members.some((m) => m.id === conn.peer)) this.setMembers(this.members.filter((m) => m.id !== conn.peer));
  }

  /** Replace the member list, announcing joins/leaves/renames in chat. Host also broadcasts it. */
  private setMembers(next: Member[]) {
    const prev = this.members;
    // A guest's first list is the room as they found it, not news.
    if (prev.length) {
      const before = new Map(prev.map((m) => [m.id, m.name]));
      const after = new Set(next.map((m) => m.id));
      for (const m of next) {
        const old = before.get(m.id);
        if (old === undefined) this.push("system", "", `${m.name} joined`);
        else if (old !== m.name) this.push("system", "", `${old} is now ${m.name}`);
      }
      for (const m of prev) if (!after.has(m.id)) this.push("system", "", `${m.name} left`);
    }
    this.members = next;
    if (this.role === "host") this.sendRoom();
  }

  private sendRoom() {
    const members = this.members.map(({ id, name }) => ({ id, name }));
    this.broadcast({ k: "room", hostId: this.hostId, locked: this.locked, members });
  }

  private push(kind: Line["kind"], name: string, text: string, mine = false) {
    // Keep the log bounded; old lines are not needed.
    this.chat = [...this.chat.slice(-99), { id: ++this.seq, kind, name, text, mine }];
  }

  private float(emoji: string) {
    const id = ++this.seq;
    this.reactions = [...this.reactions.slice(-29), { id, emoji, x: 8 + Math.random() * 84 }];
    setTimeout(() => (this.reactions = this.reactions.filter((r) => r.id !== id)), REACTION_MS);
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
    if (this.role === "host") this.fromGuest(msg, from);
    else this.fromHost(msg);
  }

  private fromGuest(msg: Msg, from: DataConnection) {
    const member = this.members.find((m) => m.id === from.peer);
    if (msg.k === "hello") {
      if (!member && this.members.length >= MEMBERS_MAX) return void from.close();
      const name = cleanName(msg.name) || "Guest";
      this.setMembers(member
        ? this.members.map((m) => (m === member ? { ...m, name } : m))
        : [...this.members, { id: from.peer, name }]);
      return;
    }
    // Ignore everything else until the guest has introduced itself.
    if (!member) return;
    if (msg.k === "chat") {
      // Stamp the name the host knows, so guests cannot speak as someone else.
      this.broadcast({ k: "chat", text: msg.text, name: member.name }, from);
      this.push("chat", member.name, msg.text);
    } else if (msg.k === "react") {
      this.broadcast(msg, from);
      this.float(msg.emoji);
    } else if (msg.k === "play" || msg.k === "pause" || msg.k === "seek") {
      if (this.locked) {
        const sync = this.syncMsg();
        if (sync) from.send(sync);
        return;
      }
      this.broadcast(msg, from);
      this.applyRemote(msg);
    }
  }

  private fromHost(msg: Msg) {
    switch (msg.k) {
      case "chat":
        return this.push("chat", msg.name ?? "Host", msg.text);
      case "react":
        return this.float(msg.emoji);
      case "room":
        this.hostId = msg.hostId;
        this.locked = msg.locked;
        return this.setMembers(msg.members);
      case "history":
        if (!this.chat.some((l) => l.kind === "chat")) for (const l of msg.lines) this.push("chat", l.name, l.text);
        return;
      case "kick":
        this.kicked = true;
        return;
      case "sync":
        this.pending = { t: msg.t, playing: msg.playing };
        if (msg.href !== location.pathname + location.search) this.redirect = msg.href;
        return this.applyPending();
      case "play":
      case "pause":
      case "seek":
        return this.applyRemote(msg);
    }
  }

  private applyRemote(msg: { k: "play" | "pause" | "seek"; t: number }) {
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
    if (Math.abs(v.currentTime - t) > DRIFT_S) v.currentTime = t;
    if (playing) void v.play().catch(() => {});
    else v.pause();
  }
}

export const watchParty = new WatchParty();
