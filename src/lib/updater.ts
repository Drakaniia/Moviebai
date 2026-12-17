import packageMetadata from "../../package.json" with { type: "json" };
import { isAndroidTv } from "./tv.ts";

export interface UpdateInfo {
  version: string;
  notes?: string;
  kind: "desktop" | "android" | "release";
  install: () => Promise<void>;
}

const RELEASES_API = "https://api.github.com/repos/Drakaniia/Moviebai/releases/latest";

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v.replace(/^v/i, "").split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export async function getAppVersion(): Promise<string> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const { getVersion } = await import("@tauri-apps/api/app");
      return await getVersion();
    } catch {
      // Fall back to the package version if Tauri IPC is unavailable.
    }
  }
  return packageMetadata.version;
}

async function checkGithubRelease(current: string, isAndroid: boolean): Promise<UpdateInfo | null> {
  const res = await fetch(RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) return null;
  const rel = (await res.json()) as {
    tag_name?: string;
    body?: string;
    html_url?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  };
  const latest = rel.tag_name ?? "";
  if (!latest || compareSemver(latest, current) <= 0) return null;

  const apks = rel.assets?.filter((a) => a.name?.endsWith(".apk")) ?? [];
  const tvApk = (a: { name?: string }) => Boolean(a.name?.endsWith("-tv.apk"));
  const apk = apks.find((a) => tvApk(a) === isAndroidTv()) ?? apks[0];
  const targetUrl = isAndroid ? apk?.browser_download_url ?? rel.html_url : rel.html_url;
  if (!targetUrl) return null;

  return {
    version: latest.replace(/^v/i, ""),
    notes: rel.body || undefined,
    kind: isAndroid ? "android" : "release",
    install: async () => {
      if (isAndroid && apk?.browser_download_url && "__TAURI_INTERNALS__" in window) {
        const { invoke } = await import("@tauri-apps/api/core");
        try {
          await invoke("plugin:apk-installer|download_and_install", { url: targetUrl });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          throw new Error(
            msg.includes("needs_install_permission")
              ? "Allow installs from this app on the settings screen that opened, then tap Download again."
              : msg,
          );
        }
        return;
      }
      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(targetUrl);
      } else {
        window.open(targetUrl, "_blank", "noopener,noreferrer");
      }
    },
  };
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return null;
  }

  const current = await getAppVersion();
  const isAndroid = /android/i.test(navigator.userAgent);
  if (isAndroid) {
    return checkGithubRelease(current, true);
  }

  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (update) {
      return {
        version: update.version,
        notes: update.body ?? undefined,
        kind: "desktop",
        install: async () => {
          await update.downloadAndInstall();
          const { relaunch } = await import("@tauri-apps/plugin-process");
          await relaunch();
        },
      };
    }
  } catch {
    // Fall back to GitHub Releases API if updater manifest is missing or unreachable.
  }

  return checkGithubRelease(current, false);
}
