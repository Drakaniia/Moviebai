export const CHAT_MAX = 300;
export const NAME_MAX = 24;
export const HISTORY_MAX = 50;
export const MEMBERS_MAX = 64;

/** Floating reactions everyone sees over the video. */
export const REACTIONS = ["😂", "😍", "😮", "😢", "👏", "🔥"];
/** Emoji the chat picker inserts into a message. */
export const EMOJIS = ["😀", "😂", "🤣", "😊", "😍", "🥰", "😎", "🤔", "😮", "😱", "😢", "😭", "😡", "🥶", "👍", "👎", "👏", "🙏", "🔥", "💯", "❤️", "💔", "🍿", "🎬"];

export type Member = { id: string; name: string };
export type ChatLine = { name: string; text: string };

export type Msg =
  | { k: "play" | "pause" | "seek"; t: number }
  | { k: "sync"; href: string; t: number; playing: boolean }
  | { k: "chat"; text: string; name?: string }
  | { k: "hello"; name: string }
  | { k: "react"; emoji: string }
  | { k: "room"; hostId: string; locked: boolean; members: Member[] }
  | { k: "history"; lines: ChatLine[] }
  | { k: "kick" };

const isText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const isMember = (v: unknown) => isRecord(v) && isText(v.id, 64) && isText(v.name, NAME_MAX);

const isLine = (v: unknown) => isRecord(v) && isText(v.name, NAME_MAX) && isText(v.text, CHAT_MAX);

export function isMsg(d: unknown): d is Msg {
  if (!isRecord(d)) return false;
  const m = d;
  switch (m.k) {
    case "chat":
      return isText(m.text, CHAT_MAX) && (m.name === undefined || isText(m.name, NAME_MAX));
    case "hello":
      return isText(m.name, NAME_MAX);
    case "react":
      return typeof m.emoji === "string" && REACTIONS.includes(m.emoji);
    case "room":
      return isText(m.hostId, 64) && typeof m.locked === "boolean" && Array.isArray(m.members) &&
        m.members.length <= MEMBERS_MAX && m.members.every(isMember) &&
        new Set(m.members.map((member: { id: unknown }) => member.id)).size === m.members.length;
    case "history":
      return Array.isArray(m.lines) && m.lines.length <= HISTORY_MAX && m.lines.every(isLine);
    case "kick":
      return true;
  }
  if (typeof m.t !== "number" || !Number.isFinite(m.t) || m.t < 0) return false;
  if (m.k === "play" || m.k === "pause" || m.k === "seek") return true;
  // Hosts only steer guests between party rooms, never to other pages or origins.
  return m.k === "sync" && typeof m.href === "string" && m.href.startsWith("/party?") && typeof m.playing === "boolean";
}

/** Collapse whitespace and cap length; empty means invalid. */
export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}

/** Stable avatar hue for a display name. */
export function nameHue(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) % 360;
  return h;
}
