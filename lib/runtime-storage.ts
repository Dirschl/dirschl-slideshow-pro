import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { tmpdir } from "os";
import { Readable } from "stream";
import { extname, join, relative, resolve, sep } from "path";

const CONTENT_TYPES: Record<string, string> = {
  ".aac": "audio/aac",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".m4a": "audio/mp4",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".srt": "application/x-subrip; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webm": "video/webm",
  ".webp": "image/webp"
};

export function getRuntimeStorageRoot() {
  return resolve(process.env.SLIDESHOW_STORAGE_DIR || join(process.cwd(), "public"));
}

export function getOfflineExportRoot() {
  const root = process.env.SLIDESHOW_STORAGE_DIR || tmpdir();
  return resolve(root, "slideshow-pro-offline-exports");
}

type StoredFileKind = "uploads" | "exports" | "offline-exports";

export function getStoredPath(kind: StoredFileKind, segments: string[]) {
  const base = kind === "offline-exports" ? getOfflineExportRoot() : resolve(getRuntimeStorageRoot(), kind);
  const candidate = resolve(base, ...segments);
  const rel = relative(base, candidate);

  if (!rel || rel === "." || rel.startsWith(`..${sep}`) || rel === "..") {
    return null;
  }

  return candidate;
}

export function publicUrlToStoredPath(url: string) {
  if (!url.startsWith("/")) return null;
  const withoutQuery = url.split(/[?#]/, 1)[0];
  const parts = withoutQuery.split("/").filter(Boolean);
  const kind = parts.shift();
  if (kind !== "uploads" && kind !== "exports") return null;
  return getStoredPath(kind, parts);
}

function parseRange(value: string | null, size: number) {
  const match = value?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;

  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Number(match[2]) : size - 1;

  if (!match[1] && match[2]) {
    const suffixLength = Number(match[2]);
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= size) {
    return { invalid: true as const, start: 0, end: 0 };
  }

  return { invalid: false as const, start, end: Math.min(end, size - 1) };
}

export async function serveStoredFile(
  kind: StoredFileKind,
  segments: string[],
  request: Request
) {
  const filePath = getStoredPath(kind, segments);
  if (!filePath) return new Response("Not found", { status: 404 });

  let info;
  try {
    info = await stat(filePath);
  } catch {
    return new Response("Not found", { status: 404 });
  }

  if (!info.isFile()) return new Response("Not found", { status: 404 });

  const contentType = CONTENT_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream";
  const range = parseRange(request.headers.get("range"), info.size);
  const commonHeaders = {
    "Accept-Ranges": "bytes",
    "Cache-Control": kind === "uploads" ? "public, max-age=31536000, immutable" : "private, max-age=3600",
    "Content-Type": contentType
  };

  if (range?.invalid) {
    return new Response(null, {
      status: 416,
      headers: { ...commonHeaders, "Content-Range": `bytes */${info.size}` }
    });
  }

  if (range) {
    const length = range.end - range.start + 1;
    const headers = {
      ...commonHeaders,
      "Content-Length": String(length),
      "Content-Range": `bytes ${range.start}-${range.end}/${info.size}`
    };
    if (request.method === "HEAD") {
      return new Response(null, { status: 206, headers });
    }
    const stream = Readable.toWeb(createReadStream(filePath, { start: range.start, end: range.end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers
    });
  }

  const headers = { ...commonHeaders, "Content-Length": String(info.size) };
  if (request.method === "HEAD") {
    return new Response(null, { headers });
  }
  const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
  return new Response(stream, {
    headers
  });
}
