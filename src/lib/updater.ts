export interface UpdateInfo {
  version: string;
  notes?: string;
  kind: "desktop" | "android";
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

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return null;
  }

  const isAndroid = /android/i.test(navigator.userAgent);
  if (isAndroid) {
    const { getVersion } = await import("@tauri-apps/api/app");
    const current = await getVersion();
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

    const apkUrl =
      rel.assets?.find((a) => a.name?.endsWith(".apk"))?.browser_download_url ??
      rel.html_url;
    if (!apkUrl) return null;

    return {
      version: latest.replace(/^v/i, ""),
      notes: rel.body || undefined,
      kind: "android",
      install: async () => {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(apkUrl);
      },
    };
  }

  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return null;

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
