/**
 * Bulk download of unencrypted original files.
 * Saves into the chosen folder with original filenames (no extra subfolder).
 * Existing complete files are skipped; partial files resume via Range.
 */

export type BulkOriginalItem = {
  url: string;
  fileName: string;
  altNames?: string[];
  size?: number | null;
};

function safeName(name: string) {
  return (
    (name || "file")
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180) || "file"
  );
}

/** Resolve + percent-encode path segments so spaces/umlauts don't 404. */
function absoluteMediaUrl(href: string) {
  try {
    const url = new URL(String(href || ""), typeof location !== "undefined" ? location.href : undefined);
    url.pathname = url.pathname
      .split("/")
      .map((part) => {
        if (!part) return part;
        try {
          return encodeURIComponent(decodeURIComponent(part));
        } catch {
          return encodeURIComponent(part);
        }
      })
      .join("/");
    return url.href;
  } catch {
    return String(href || "");
  }
}

function formatBytes(bytes: number) {
  if (!bytes || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function resolveTotalSize(url: string, known?: number | null) {
  if (known && known > 0) return known;
  try {
    const head = await fetch(url, { method: "HEAD", cache: "no-store" });
    const length = Number(head.headers.get("content-length") || 0);
    if (length > 0) return length;
  } catch {
    /* fall through */
  }
  // Some hosts reject HEAD — probe with a 1-byte Range instead.
  try {
    const probe = await fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-0" },
      cache: "no-store"
    });
    const range = probe.headers.get("content-range") || "";
    const match = range.match(/\/(\d+)\s*$/);
    if (match) return Number(match[1]) || 0;
    const full = Number(probe.headers.get("content-length") || 0);
    if (probe.status === 200 && full > 0) return full;
  } catch {
    /* fall through */
  }
  return 0;
}

async function downloadPlainWithResume(
  url: string,
  fileHandle: FileSystemFileHandle,
  expectedSize: number,
  onProgress?: (received: number, total: number) => void
) {
  const existing = await fileHandle.getFile();
  let offset = existing.size || 0;

  if (expectedSize > 0 && offset >= expectedSize) {
    onProgress?.(expectedSize, expectedSize);
    return { skipped: true as const };
  }

  if (expectedSize > 0 && offset > expectedSize) {
    offset = 0;
  }

  const headers: HeadersInit = {};
  if (offset > 0) headers.Range = `bytes=${offset}-`;

  const response = await fetch(url, { headers, cache: "no-store" });
  if (!(response.ok || response.status === 206)) {
    throw new Error(`Download failed (${response.status})`);
  }

  const restarted = offset > 0 && response.status === 200;
  if (restarted) offset = 0;

  const writable = await fileHandle.createWritable({
    keepExistingData: offset > 0 && !restarted
  });
  if (offset > 0 && !restarted) await writable.seek(offset);

  const reader = response.body?.getReader();
  const contentLength = Number(response.headers.get("content-length") || 0);
  const total =
    expectedSize ||
    (response.status === 206 ? offset + contentLength : contentLength) ||
    0;

  if (!reader) {
    const buffer = await response.arrayBuffer();
    await writable.write(new Uint8Array(buffer));
    await writable.close();
    onProgress?.(total || buffer.byteLength, total || buffer.byteLength);
    return { skipped: false as const };
  }

  let received = offset;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    await writable.write(chunk.value);
    received += chunk.value.byteLength;
    onProgress?.(received, total || received);
  }
  await writable.close();
  return { skipped: false as const };
}

async function writeManifest(
  dir: FileSystemDirectoryHandle,
  payload: Record<string, unknown>
) {
  try {
    const handle = await dir.getFileHandle(".sp-download-manifest.json", { create: true });
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(payload, null, 2));
    await writable.close();
  } catch {
    /* non-fatal */
  }
}

async function openExistingHandle(
  dir: FileSystemDirectoryHandle,
  names: string[]
): Promise<{ handle: FileSystemFileHandle; name: string; size: number } | null> {
  for (const name of names) {
    try {
      const handle = await dir.getFileHandle(name, { create: false });
      const file = await handle.getFile();
      return { handle, name, size: file.size || 0 };
    } catch {
      /* try next */
    }
  }
  return null;
}

export function isEmbeddedFrame() {
  if (typeof window === "undefined") return false;
  try {
    return window.top !== window;
  } catch {
    return true;
  }
}

export function canUseBulkFolderDownload() {
  if (typeof window === "undefined") return false;
  if (!("showDirectoryPicker" in window)) return false;
  if (isEmbeddedFrame()) return false;
  return true;
}

export type BulkDownloadOptions = {
  scope?: string;
  onStatus?: (message: string) => void;
  onProgress?: (info: {
    done: number;
    total: number;
    fileName: string;
    fileReceived: number;
    fileTotal: number;
    skipped: number;
  }) => void;
};

export async function downloadOriginalsToFolder(
  items: BulkOriginalItem[],
  options: BulkDownloadOptions | ((message: string) => void) = {}
) {
  const opts: BulkDownloadOptions =
    typeof options === "function" ? { onStatus: options } : options;
  const onStatus = opts.onStatus;
  const onProgress = opts.onProgress;
  const scope = opts.scope || "default";

  if (!items.length) throw new Error("No originals available");
  if (isEmbeddedFrame()) {
    throw new Error(
      "Folder download is blocked inside embeds. Open the show in a new tab, then use Download all."
    );
  }
  if (!canUseBulkFolderDownload()) {
    throw new Error("Chrome/Edge required for resumable folder downloads");
  }

  const planned = items.map((item) => {
    const fileName = safeName(item.fileName);
    const altNames = Array.from(
      new Set((item.altNames || []).map(safeName).filter((name) => name && name !== fileName))
    );
    return { ...item, url: absoluteMediaUrl(item.url), fileName, altNames };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dir = (await (window as any).showDirectoryPicker({
    mode: "readwrite"
  })) as FileSystemDirectoryHandle;

  await writeManifest(dir, {
    slug: scope,
    updatedAt: new Date().toISOString(),
    files: planned.map((item) => ({
      name: item.fileName,
      altNames: item.altNames,
      size: item.size || null,
      url: item.url
    }))
  });

  let done = 0;
  let skipped = 0;
  const total = planned.length;

  onStatus?.(`Comparing ${total} original(s) in selected folder…`);

  for (const item of planned) {
    const expectedSize = await resolveTotalSize(item.url, item.size);
    const candidates = [item.fileName, ...item.altNames];
    const existing = await openExistingHandle(dir, candidates);

    if (existing && expectedSize > 0 && existing.size >= expectedSize) {
      skipped += 1;
      done += 1;
      onProgress?.({
        done,
        total,
        fileName: existing.name,
        fileReceived: expectedSize,
        fileTotal: expectedSize,
        skipped
      });
      onStatus?.(
        `${done}/${total} · skipped (already complete) · ${existing.name}`
      );
      continue;
    }

    const targetName = existing?.name || item.fileName;
    const handle =
      existing?.handle || (await dir.getFileHandle(item.fileName, { create: true }));
    const existingSize = existing?.size || 0;

    if (existingSize > 0 && expectedSize > 0 && existingSize < expectedSize) {
      onStatus?.(
        `${done + 1}/${total} · resuming ${targetName} (${formatBytes(existingSize)} / ${formatBytes(expectedSize)})`
      );
    } else {
      onStatus?.(`${done + 1}/${total} · ${targetName}`);
    }

    const result = await downloadPlainWithResume(
      item.url,
      handle,
      expectedSize,
      (received, fileTotal) => {
        onProgress?.({
          done,
          total,
          fileName: targetName,
          fileReceived: received,
          fileTotal: fileTotal || expectedSize,
          skipped
        });
        const pct = fileTotal > 0 ? Math.round((received / fileTotal) * 100) : 0;
        onStatus?.(
          `${done + 1}/${total} · ${targetName} · ${formatBytes(received)}${
            fileTotal ? ` / ${formatBytes(fileTotal)} (${pct}%)` : ""
          }`
        );
      }
    );
    if (result.skipped) skipped += 1;
    done += 1;
    onProgress?.({
      done,
      total,
      fileName: targetName,
      fileReceived: expectedSize || 0,
      fileTotal: expectedSize || 0,
      skipped
    });
  }

  const summary = skipped
    ? `Done: ${done}/${total} · ${skipped} already on disk (resumed/skipped)`
    : `Done: ${done}/${total} original(s)`;
  onStatus?.(summary);
  return { done, skipped, total };
}
