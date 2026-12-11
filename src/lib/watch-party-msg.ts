export const CHAT_MAX = 300;

export type Msg =
  | { k: "play" | "pause" | "seek"; t: number }
  | { k: "sync"; href: string; t: number; playing: boolean }
  | { k: "chat"; text: string };

export function isMsg(d: unknown): d is Msg {
  if (typeof d !== "object" || d === null) return false;
  const m = d as Record<string, unknown>;
  if (m.k === "chat") return typeof m.text === "string" && m.text.trim().length > 0 && m.text.length <= CHAT_MAX;
  if (typeof m.t !== "number" || !Number.isFinite(m.t) || m.t < 0) return false;
  if (m.k === "play" || m.k === "pause" || m.k === "seek") return true;
  return m.k === "sync" && typeof m.href === "string" && m.href.startsWith("/") && !/^\/[\/\\]/.test(m.href) && typeof m.playing === "boolean";
}
