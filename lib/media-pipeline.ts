import { makeVideoPoster } from "@/lib/video-poster";
import { scaleJpeg } from "@/lib/image-tools";
import { randomUUID } from "crypto";
import { access, copyFile, mkdir, stat, writeFile } from "fs/promises";
import { extname, join, relative } from "path";
import { execFile } from "child_process";
import { resolveFfmpegPath, resolveFfprobePath } from "@/lib/ffmpeg-tools";
import { getRuntimeStorageRoot } from "@/lib/runtime-storage";
import {
  derivativeFilenames,
  labelFromFilename,
  makeWebSlug,
  sanitizeOriginalFilename
} from "@/lib/media-names";

const DEFAULT_AUDIO_THUMB_URL = "/audio-default.svg";

function extFromMime(mimeType: string) {
  if (mimeType.startsWith("image/")) {
    if (mimeType.includes("png")) return ".png";
    if (mimeType.includes("webp")) return ".webp";
    if (mimeType.includes("gif")) return ".gif";
    return ".jpg";
  }

  if (mimeType.startsWith("video/")) return ".mp4";
  if (mimeType.startsWith("audio/")) return ".mp3";
  return ".bin";
}

function toPublicPath(absolutePath: string) {
  const uploadRoot = join(getRuntimeStorageRoot(), "uploads");
  const suffix = relative(uploadRoot, absolutePath).replace(/\\/g, "/");
  if (!suffix || suffix.startsWith("../")) return null;
  return `/uploads/${suffix}`;
}

function runExec(file: string, args: string[]) {
  return new Promise<boolean>((resolve) => {
    execFile(file, args, (error) => {
      if (error) {
        resolve(false);
        return;
      }
      resolve(true);
    });
  });
}

function runExecCapture(file: string, args: string[]) {
  return new Promise<{ ok: boolean; stdout: string }>((resolve) => {
    execFile(file, args, (error, stdout) => {
      if (error) {
        resolve({ ok: false, stdout: "" });
        return;
      }
      resolve({ ok: true, stdout: String(stdout || "") });
    });
  });
}

async function fileExists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function buildImageDerivatives(
  originalPath: string,
  local4kPath: string,
  webFhdPath: string,
  thumb240Path: string
) {
  // Always emit JPEG derivatives so ffmpeg/web export can read them reliably (HEIC etc.).
  const localOk = await scaleJpeg(originalPath, local4kPath, 3840);
  const webOk = await scaleJpeg(originalPath, webFhdPath, 1920);
  const thumbOk = await scaleJpeg(originalPath, thumb240Path, 240);

  if (!localOk || !(await fileExists(local4kPath))) {
    await copyFile(originalPath, local4kPath);
  }

  if (!webOk || !(await fileExists(webFhdPath))) {
    await copyFile(originalPath, webFhdPath);
  }

  if (!thumbOk || !(await fileExists(thumb240Path))) {
    await copyFile(originalPath, thumb240Path);
  }
}

/**
 * Fast-import leaves full-size copies as "4k/fhd". Detect that and rebuild real
 * scaled JPEGs so website export does not feed 50–100 MP originals into ffmpeg.
 */
export async function ensureReadyImageDerivatives(input: {
  originalPath: string;
  local4kPath: string;
  webFhdPath: string;
  thumb240Path: string;
}): Promise<{ rebuilt: boolean; sourcePath: string }> {
  const originalStat = await stat(input.originalPath);

  const isStub = async (derivativePath: string) => {
    if (!(await fileExists(derivativePath))) return true;
    if (derivativePath === input.originalPath) return true;
    try {
      const st = await stat(derivativePath);
      // Identical size → almost certainly a fast-import copy of the original.
      if (originalStat.size >= 1_000_000 && st.size === originalStat.size) return true;
      return false;
    } catch {
      return true;
    }
  };

  const rebuilt =
    (await isStub(input.local4kPath)) ||
    (await isStub(input.webFhdPath)) ||
    (await isStub(input.thumb240Path));

  if (rebuilt) {
    await buildImageDerivatives(
      input.originalPath,
      input.local4kPath,
      input.webFhdPath,
      input.thumb240Path
    );
  }

  const sourcePath = (await fileExists(input.local4kPath))
    ? input.local4kPath
    : (await fileExists(input.webFhdPath))
      ? input.webFhdPath
      : input.originalPath;

  return { rebuilt, sourcePath };
}

async function buildVideoDerivative(originalPath: string, outputPath: string, maxWidth: number) {
  const scale = `scale='min(${maxWidth},iw)':-2`;
  const ffmpeg = await resolveFfmpegPath();

  const ok = await runExec(ffmpeg, [
    "-y",
    "-i",
    originalPath,
    "-vf",
    scale,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "21",
    "-c:a",
    "aac",
    outputPath
  ]);

  if (!ok || !(await fileExists(outputPath))) {
    await copyFile(originalPath, outputPath);
  }
}

function readAudioTag(tags: Record<string, unknown> | null | undefined, keys: string[]) {
  if (!tags) return null;
  for (const key of keys) {
    const value = tags[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    const lowerKey = Object.keys(tags).find((candidate) => candidate.toLowerCase() === key.toLowerCase());
    if (lowerKey) {
      const lowerValue = tags[lowerKey];
      if (typeof lowerValue === "string" && lowerValue.trim()) {
        return lowerValue.trim();
      }
    }
  }
  return null;
}

async function extractAudioMetaAndCover(input: {
  originalPath: string;
  targetDir: string;
  storageSlug: string;
}) {
  const ffprobe = await resolveFfprobePath();
  const probe = await runExecCapture(ffprobe, [
    "-v",
    "quiet",
    "-print_format",
    "json",
    "-show_format",
    input.originalPath
  ]);

  let title: string | null = null;
  let artist: string | null = null;

  if (probe.ok && probe.stdout) {
    try {
      const payload = JSON.parse(probe.stdout) as { format?: { tags?: Record<string, unknown> } };
      const tags = payload.format?.tags;
      title = readAudioTag(tags, ["title"]);
      artist = readAudioTag(tags, ["artist", "album_artist"]);
    } catch {
      // Ignore malformed metadata payloads.
    }
  }

  const rawCoverPath = join(input.targetDir, `${input.storageSlug}-cover-raw.jpg`);
  const cover1080Path = join(input.targetDir, `${input.storageSlug}-cover-1080.jpg`);
  const cover240Path = join(input.targetDir, `${input.storageSlug}-cover-240.jpg`);

  const ffmpeg = await resolveFfmpegPath();

  const coverExtracted = await runExec(ffmpeg, [
    "-y",
    "-i",
    input.originalPath,
    "-map",
    "0:v:0",
    "-frames:v",
    "1",
    rawCoverPath
  ]);

  if (coverExtracted && (await fileExists(rawCoverPath))) {
    const cover1080Ok = await runExec(ffmpeg, [
      "-y",
      "-i",
      rawCoverPath,
      "-vf",
      "scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080",
      cover1080Path
    ]);
    const cover240Ok = await runExec(ffmpeg, [
      "-y",
      "-i",
      rawCoverPath,
      "-vf",
      "scale=240:240:force_original_aspect_ratio=increase,crop=240:240",
      cover240Path
    ]);

    if (cover1080Ok && cover240Ok && (await fileExists(cover1080Path)) && (await fileExists(cover240Path))) {
      return {
        title,
        artist,
        coverUrl: toPublicPath(cover1080Path) || DEFAULT_AUDIO_THUMB_URL,
        coverThumbUrl: toPublicPath(cover240Path) || DEFAULT_AUDIO_THUMB_URL
      };
    }
  }

  return {
    title,
    artist,
    coverUrl: DEFAULT_AUDIO_THUMB_URL,
    coverThumbUrl: DEFAULT_AUDIO_THUMB_URL
  };
}

export async function processUploadedAsset(input: {
  showId: string;
  file: File;
  /** Skip heavy 4K/FHD derivatives — use original (+ quick thumb). Best for 500–2000 imports. */
  fast?: boolean;
}) {
  const originalFilename = sanitizeOriginalFilename(input.file.name || "upload.bin");
  const extension = extname(originalFilename) || extFromMime(input.file.type || "application/octet-stream");
  const displayTitle = labelFromFilename(originalFilename) || "asset";
  const storageSlug = makeWebSlug(displayTitle);
  const itemId = `${Date.now()}-${randomUUID().slice(0, 8)}`;

  const targetDir = join(getRuntimeStorageRoot(), "uploads", input.showId, itemId);
  await mkdir(targetDir, { recursive: true });

  // 1) Original keeps the original filename.
  const originalPath = join(targetDir, originalFilename);
  const bytes = Buffer.from(await input.file.arrayBuffer());
  await writeFile(originalPath, bytes);

  const mime = input.file.type || "application/octet-stream";
  const isImage = mime.startsWith("image/");
  const isVideo = mime.startsWith("video/");
  const isAudio = mime.startsWith("audio/");
  const fast = Boolean(input.fast);

  // Image derivatives are always JPEG so publish/ffmpeg never sees HEIC/RAW blobs.
  const derivativeExt = isImage ? ".jpg" : extension;
  const names = derivativeFilenames(storageSlug, derivativeExt);
  const local4kPath = join(targetDir, names.local4k);
  const webFhdPath = join(targetDir, names.webFhd);
  const thumb240Path = join(targetDir, names.thumb240);

  if (isImage) {
    if (fast) {
      // Fast import: only a small JPEG thumb now. 4K/FHD stubs are rebuilt on publish.
      await copyFile(originalPath, local4kPath);
      await copyFile(originalPath, webFhdPath);
      const thumbOk = await scaleJpeg(originalPath, thumb240Path, 240);
      if (!thumbOk || !(await fileExists(thumb240Path))) {
        await copyFile(originalPath, thumb240Path);
      }
    } else {
      await buildImageDerivatives(originalPath, local4kPath, webFhdPath, thumb240Path);
    }
  } else if (isVideo) {
    await copyFile(originalPath, local4kPath);
    if (fast) {
      await copyFile(originalPath, webFhdPath);
    } else {
      await buildVideoDerivative(originalPath, webFhdPath, 1920);
    }
  } else if (!isAudio) {
    await copyFile(originalPath, local4kPath);
    await copyFile(originalPath, webFhdPath);
    await copyFile(originalPath, thumb240Path);
  }

  const audioMeta = isAudio
    ? await extractAudioMetaAndCover({
        originalPath,
        targetDir,
        storageSlug
      })
    : null;

  const originalUrl = toPublicPath(originalPath) || "/";
  const local4kUrl = isAudio ? originalUrl : toPublicPath(local4kPath) || originalUrl;
  const webFhdUrl = isAudio ? originalUrl : toPublicPath(webFhdPath) || originalUrl;
  const thumb240Url = isAudio ? originalUrl : toPublicPath(thumb240Path) || originalUrl;

  return {
    kind: isImage ? "IMAGE" : isVideo ? "VIDEO" : isAudio ? "AUDIO" : "IMAGE",
    mimeType: mime,
    originalFilename,
    displayTitle,
    storageSlug,
    originalUrl,
    local4kUrl,
    webFhdUrl,
    thumb240Url: isVideo ? undefined : thumb240Url,
    posterUrl: isVideo ? await makeVideoPoster(input.showId, { videoPath: originalPath, seconds: 0.5 })
      || await makeVideoPoster(input.showId, { videoPath: originalPath }) : null,
    audioTitle: audioMeta?.title || null,
    audioArtist: audioMeta?.artist || null,
    audioCoverUrl: audioMeta?.coverUrl || null,
    audioCoverThumbUrl: audioMeta?.coverThumbUrl || null
  };
}

export { makeWebSlug, toPublicPath };
