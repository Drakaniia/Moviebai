import { invoke } from "@tauri-apps/api/core";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function proxyFetchText(
  url: string,
  headers?: Record<string, string>,
  useRustProxy = true,
): Promise<string> {
  if (useRustProxy && isTauriRuntime()) {
    return invoke<string>("proxy_fetch_text", {
      url,
      headers: headers && Object.keys(headers).length > 0 ? headers : null,
    });
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

export async function proxyFetchBytes(
  url: string,
  headers?: Record<string, string>,
  useRustProxy = true,
): Promise<ArrayBuffer> {
  if (useRustProxy && isTauriRuntime()) {
    return invoke<ArrayBuffer>("proxy_fetch_bytes", {
      url,
      headers: headers && Object.keys(headers).length > 0 ? headers : null,
    });
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.arrayBuffer();
}

export interface ProbeResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  verified?: boolean;
  hasPlayer?: boolean;
  challenged?: boolean;
}

export async function probeUrl(
  url: string,
  headers?: Record<string, string>,
  _useRustProxy = true,
  timeoutMs = 3000,
  title?: string,
): Promise<ProbeResult> {
  // Always use Rust probing inside Tauri: browser no-cors fetch cannot read status or body.
  if (isTauriRuntime()) {
    try {
      return await invoke<ProbeResult>("probe_url", {
        url,
        headers: headers && Object.keys(headers).length > 0 ? headers : null,
        timeoutMs,
        title: title?.trim() || null,
      });
    } catch {
      return { ok: false, status: 0, latencyMs: timeoutMs };
    }
  }

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(url, { mode: "no-cors", signal: controller.signal });
    return { ok: true, status: 200, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, status: 0, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

export async function syncAdblockState(enabled: boolean): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      (
        window as Window & {
          MoviebaiAndroid?: { setAdblockEnabled?: (enabled: boolean) => void };
        }
      ).MoviebaiAndroid?.setAdblockEnabled?.(enabled);
    } catch {
      // Ignore outside Android WebView
    }
  }
  if (!isTauriRuntime()) return;
  try {
    await invoke("set_adblock_enabled", { enabled });
  } catch {
    // Ignore when running outside Tauri
  }
}

export async function getAdblockStats(): Promise<{ enabled: boolean; blockedCount: number } | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<{ enabled: boolean; blockedCount: number }>("get_adblock_stats");
  } catch {
    return null;
  }
}
