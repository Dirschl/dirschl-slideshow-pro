import { resolveSlideSubtitle, shortenedFilename, YOUTUBE_OFFLINE_TEXT, type SubtitleMode } from "@/lib/slide-media";
import { staticPublishRestriction } from "@/lib/publish-safety";
import { resolveSubtitleRenderStyle, subtitleStyleToReactStyle } from "@/lib/subtitle-style";
import { randomUUID } from "crypto";
import { createWriteStream, existsSync } from "fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "fs/promises";
import { basename, join } from "path";
import { tmpdir } from "os";
// Archiver 7 is CommonJS; its current DefinitelyTyped package omits the default export.
// @ts-expect-error CommonJS default import is provided at runtime through esModuleInterop.
import archiver from "archiver";
import { execFile } from "child_process";
import { resolveFfmpegPath } from "@/lib/ffmpeg-tools";
import { imageDimensions, scaleJpeg } from "@/lib/image-tools";
import { desktopDownloadsDir, uniqueDownloadPath } from "@/lib/export-destination";
import { ensureReadyImageDerivatives } from "@/lib/media-pipeline";
import { getOfflineExportRoot, getRuntimeStorageRoot, publicUrlToStoredPath } from "@/lib/runtime-storage";
import {
  buildManifestFromFolder,
  hashFileSha256,
  remoteFilesMatchSource,
  takeRemoteFiles,
  type ManifestFile,
  type WebsiteManifest
} from "@/lib/web-manifest";
import { makeWebSlug } from "@/lib/media-names";
import {
  DEFAULT_BRAND_LOGO_URL,
  DEFAULT_OG_IMAGE_ABSOLUTE_URL,
  defaultBrandHtml,
  withBrandDefaults
} from "@/lib/brand-defaults";
import { APP_VERSION } from "@/lib/app-version";
import { accessRequiresToken, resolveAccessMode } from "@/lib/access-policy";

export type WebsiteExportProgress = {
  stage: "export";
  message: string;
  current: number;
  total: number;
  percent: number;
};

type WebExportSlide = {
  id: string;
  type: "IMAGE" | "VIDEO" | "TEXT" | "REDIRECT";
  customSubtitle?: string | null;
  subtitleMode?: SubtitleMode | null;
  metadataTitle?: string | null;
  youtubeId?: string | null;
  youtubeUrl?: string | null;
  posterUrl?: string | null;
  originalFileName?: string | null;
  useFileNameSubtitle?: boolean;
  textContent?: string | null;
  textLayout?: string | null;
  textHtml?: string | null;
  textCss?: string | null;
  textBlocks?: unknown[] | null;
  redirectUrl?: string | null;
  durationMs?: number | null;
  transitionMs?: number | null;
  approvalStatus?: string | null;
  cropApplied?: boolean;
  asset?: {
    originalFilename: string;
    originalUrl: string;
    local4kUrl: string | null;
    webFhdUrl: string | null;
    thumb240Url?: string | null;
  } | null;
};

type WebExportTrack = {
  title?: string | null;
  artist?: string | null;
  approvalStatus?: string | null;
  asset: {
    originalFilename: string;
    originalUrl: string;
    local4kUrl: string | null;
    webFhdUrl: string | null;
  };
};

type WebExportShow = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ogImageUrl?: string | null;
  defaultSlideMs: number;
  transitionMs: number;
  blendMode?: "HARD" | "SOFT";
  loopEnabled: boolean;
  mutedByDefault: boolean;
  audioEnabled?: boolean;
  blurEdges?: boolean;
  subtitlesEnabled?: boolean;
  subtitleCss?: string | null;
  subtitleBgColor?: string | null;
  brandLogoUrl?: string | null;
  brandHtml?: string | null;
  brandLinkUrl?: string | null;
  watermarkUrl?: string | null;
  watermarkX?: number | null;
  watermarkY?: number | null;
  watermarkScale?: number | null;
  watermarkOpacity?: number | null;
  publicEnabled?: boolean;
  accessMode?: "public" | "token" | "token_email" | string | null;
  accessToken?: string | null;
  downloadsEnabled?: boolean;
  downloadEmailVerification?: boolean;
  shareEnabled?: boolean;
  seoIndex?: boolean;
  slides: WebExportSlide[];
  tracks: WebExportTrack[];
};

function safeName(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/(^-|-$)+/g, "")
    .toLowerCase() || "slideshow";
}

/** Keep the photographer's original filename; only strip illegal path characters. */
function downloadSafeName(value: string) {
  return (
    basename(value || "file")
      .normalize("NFC")
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180) || "file"
  );
}

function labelFromFile(value?: string | null) {
  return (value || "").replace(/\.[^./\\]+$/u, "").trim();
}

function runExec(file: string, args: string[], timeoutMs = 120_000) {
  return new Promise<{ ok: boolean; stdout: string; stderr: string }>((resolve) => {
    execFile(file, args, { timeout: timeoutMs, killSignal: "SIGKILL" }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ""), stderr: String(stderr || error?.message || "") });
    });
  });
}

async function exportJpeg(sourcePath: string, targetPath: string, maxEdge: number) {
  if (!(await scaleJpeg(sourcePath, targetPath, maxEdge))) {
    throw new Error(`Could not create JPEG: ${basename(targetPath)}`);
  }
}

async function zipDirectory(
  source: string,
  target: string,
  rootName: string,
  onProgress?: (processed: number, total: number) => void,
  store = false
) {
  let totalBytes = 0;
  if (onProgress) {
    for (const entry of await readdir(source, { withFileTypes: true, recursive: true })) {
      if (entry.isFile()) totalBytes += (await stat(join(entry.parentPath ?? entry.path, entry.name))).size;
    }
  }

  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(target);
    const archive = archiver("zip", store ? { store: true } : { zlib: { level: 9 } });
    output.once("close", resolve);
    output.once("error", reject);
    archive.once("error", reject);
    if (onProgress) {
      archive.on("progress", ({ fs }: { fs: { processedBytes: number } }) => {
        onProgress(fs.processedBytes, totalBytes);
      });
    }
    archive.pipe(output);
    archive.directory(source, rootName);
    void archive.finalize();
  });
}

function exportCacheRoot() {
  return join(getRuntimeStorageRoot(), "web-export-cache");
}

/**
 * Readable, web-safe media filenames from the slide title (slug) plus a short
 * content hash so renames/reorders bust caches without colliding.
 */
function mediaStem(kind: "img" | "vid" | "aud", title: string, sourceHash: string) {
  const slug = makeWebSlug(title || kind);
  return `${slug}-${sourceHash.slice(0, 8)}`;
}

async function readCacheFile(sourceHash: string, cacheName: string, targetPath: string) {
  const cached = join(exportCacheRoot(), sourceHash, cacheName);
  try {
    await copyFile(cached, targetPath);
    return true;
  } catch {
    return false;
  }
}

async function writeCacheFile(sourceHash: string, cacheName: string, sourcePath: string) {
  const dir = join(exportCacheRoot(), sourceHash);
  await mkdir(dir, { recursive: true });
  await copyFile(sourcePath, join(dir, cacheName));
}

async function renderOrCache(
  ffmpeg: string,
  sourcePath: string,
  sourceHash: string,
  cacheName: string,
  targetPath: string,
  args: string[]
) {
  if (await readCacheFile(sourceHash, cacheName, targetPath)) {
    return;
  }
  const rendered = await runExec(ffmpeg, args);
  if (!rendered.ok) {
    throw new Error(rendered.stderr || `Conversion failed for ${cacheName}`);
  }
  await writeCacheFile(sourceHash, cacheName, targetPath);
}

async function exportImageOrCache(
  sourcePath: string,
  sourceHash: string,
  cacheName: string,
  targetPath: string,
  maxEdge: number
) {
  if (await readCacheFile(sourceHash, cacheName, targetPath)) {
    return;
  }
  await exportJpeg(sourcePath, targetPath, maxEdge);
  await writeCacheFile(sourceHash, cacheName, targetPath);
}

export function staticPlayerHtml(
  show: WebExportShow,
  config: Record<string, unknown>,
  offlinePlayer?: string,
  scriptNonce?: string,
  playerVersion = APP_VERSION
) {
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  const title = show.title.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character] || character);

  const pageTitle = String(config.seoTitle || show.title || title).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character] || character);
  const description = String(
    config.seoDescription ||
      show.description ||
      `${show.title} — presented with DIRSCHL Slideshow Pro`
  ).replace(/"/g, "&quot;");
  const ogImage = String(config.ogImageUrl || DEFAULT_OG_IMAGE_ABSOLUTE_URL);
  const allowIndex = config.publicEnabled === true && config.seoIndex === true;
  const robots = allowIndex ? "index,follow" : "noindex,nofollow";
  const shareButtonClass = config.shareEnabled === true ? "sp-control" : "sp-control sp-hidden";
  const muteButtonClass = config.audioEnabled === true ? "sp-control" : "sp-control sp-hidden";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
  <meta http-equiv="Pragma" content="no-cache">
  <title>${pageTitle}</title>
  <meta name="description" content="${description}">
  <meta name="robots" content="${robots}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${pageTitle}">
  <meta property="og:description" content="${description}">
  <meta property="og:image" content="${ogImage}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${pageTitle}">
  <meta name="twitter:description" content="${description}">
  <meta name="twitter:image" content="${ogImage}">
  <style>
    *{box-sizing:border-box}html,body{width:100%;height:100%;margin:0;background:#000;overflow:hidden;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif}button{font:inherit}
    body.sp-fs-body,html:fullscreen body,html:-webkit-full-screen body{display:flex!important;align-items:center;justify-content:center;position:relative;width:100vw!important;height:100vh!important;margin:0;background:#000}
    body.sp-css-fs{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;overflow:hidden!important;background:#000!important;z-index:2147483000}
    #sp-root{container-type:inline-size;position:relative;width:100%;height:100%;min-height:240px;background:#000;color:#fff;isolation:isolate;outline:none}#sp-root.sp-controls-hidden{cursor:none}
    #sp-root.sp-fs,html:fullscreen #sp-root,html:-webkit-full-screen #sp-root{position:relative;left:auto;top:auto;flex:0 0 auto;width:min(100vw,calc(100vh * 16 / 9));height:min(100vh,calc(100vw * 9 / 16));min-width:320px;min-height:180px;transform:none}
    #sp-root.sp-css-fs{position:relative;width:100%!important;height:100%!important;min-width:0;min-height:0;z-index:1;transform:none}
    #sp-stage{position:absolute;inset:0;overflow:hidden;background:#000;touch-action:pan-y pinch-zoom}.sp-media{position:absolute;inset:0;width:100%;height:100%;opacity:0}.sp-media.sp-soft{transition:opacity var(--sp-transition,700ms) ease}.sp-media.ready{opacity:1}.sp-slide-wrap{position:absolute;inset:0;overflow:hidden}.sp-blur-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(28px);transform:scale(1.25);opacity:.8;pointer-events:none}.sp-image,.sp-video{position:relative;z-index:1;width:100%;height:100%;object-fit:contain}.sp-watermark{position:absolute;z-index:3;transform:translate(-50%,-50%);max-width:40%;height:auto;pointer-events:none;user-select:none}.sp-text{display:flex;align-items:center;justify-content:center;padding:8vw;text-align:center;font-size:clamp(24px,4vw,72px);background:#080b12}.sp-custom{overflow:auto}.sp-link{display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:#fff;font-size:clamp(22px,4vw,56px);text-decoration:none;background:#080b12}
    #sp-subtitle{position:absolute;z-index:4;left:50%;bottom:max(22px,4vh);width:max-content;max-width:calc(100% - 32px);transform:translateX(-50%);padding:.55em .9em;border-radius:.8em;background:rgba(0,0,0,.68);font-size:clamp(14px,2vw,30px);line-height:1.2;text-align:center;text-shadow:0 1px 2px #000;pointer-events:none}
    #sp-actions{position:absolute;right:18px;top:18px;z-index:5;display:flex;gap:10px}.sp-control{display:grid;place-items:center;width:48px;height:48px;border:1px solid rgba(255,255,255,.38);border-radius:999px;background:rgba(0,0,0,.48);color:#fff;cursor:pointer;opacity:1;backdrop-filter:blur(8px);transition:opacity .3s ease,background .2s,transform .2s;text-decoration:none}.sp-controls-hidden .sp-control{opacity:0;pointer-events:none}.sp-control:hover{background:rgba(0,0,0,.78);transform:scale(1.05)}.sp-hidden{display:none!important}
    #sp-strip{position:absolute;left:0;right:0;bottom:0;z-index:30;display:flex;gap:8px;overflow-x:auto;padding:28px 12px 12px;background:linear-gradient(to top,rgba(0,0,0,.92),rgba(0,0,0,.55),transparent);scrollbar-width:thin}#sp-strip-track{display:flex;gap:8px;margin:0 auto}.sp-strip-item{flex:0 0 auto;width:96px;height:56px;padding:0;border:1px solid rgba(255,255,255,.22);border-radius:8px;overflow:hidden;background:#000;color:#94a3b8;font-size:10px;cursor:pointer}.sp-strip-item.active{border-color:#67e8f9;box-shadow:0 0 0 2px rgba(34,211,238,.35)}.sp-strip-item img{display:block;width:100%;height:100%;object-fit:cover}
    #sp-gallery{position:absolute;inset:0;z-index:20;overflow:auto;background:rgba(0,0,0,.94);padding:18px;cursor:default}#sp-gallery-head{position:sticky;top:-18px;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:16px;margin:-18px -18px 16px;padding:16px 18px;background:rgba(4,6,10,.94);backdrop-filter:blur(10px)}#sp-gallery-title{font-size:14px;color:#e2e8f0}#sp-gallery-close{border:1px solid #64748b;border-radius:8px;background:#0f172a;color:#fff;padding:7px 11px;cursor:pointer}#sp-gallery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.sp-gallery-card{min-width:0;border:1px solid #334155;border-radius:10px;background:#0f172a;padding:7px;color:#fff;text-align:left;cursor:pointer;transition:.2s}.sp-gallery-card:hover,.sp-gallery-card:focus-visible{border-color:#67e8f9;transform:translateY(-2px);outline:none}.sp-gallery-card.active{border-color:#22d3ee;box-shadow:0 0 0 2px rgba(34,211,238,.3)}.sp-gallery-thumb{display:flex;align-items:center;justify-content:center;width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:6px;background:#000;color:#94a3b8;font-size:12px;text-align:center}.sp-gallery-thumb img{width:100%;height:100%;object-fit:contain;background:#000}.sp-gallery-label{display:block;margin-top:7px;overflow:hidden;color:#e2e8f0;font-size:12px;text-overflow:ellipsis;white-space:nowrap}
    .sp-empty,.sp-youtube-start{display:grid;place-items:center;width:100%;height:100%;color:#fff;background:#080b12;text-align:center}.sp-youtube-start{position:absolute;inset:0;z-index:2;border:0;background:transparent;cursor:pointer}.sp-youtube-start[hidden]{display:none}.sp-youtube-start span{padding:.75em 1em;border-radius:999px;background:rgba(0,0,0,.8)}.sp-youtube-frame{position:absolute;inset:0;z-index:2;width:100%;height:100%;border:0}
    .sp-youtube-poster{object-fit:cover}
    #sp-video-controls{position:absolute;z-index:8;inset:auto 10px 10px;display:flex;align-items:center;gap:8px;padding:8px;border:1px solid rgba(255,255,255,.25);border-radius:12px;background:rgba(0,0,0,.82);color:white;touch-action:manipulation;cursor:auto}#sp-video-controls button{flex:none;min-width:36px;min-height:36px;padding:0 6px;border:0;border-radius:6px;color:inherit;background:rgba(255,255,255,.14);cursor:pointer}#sp-video-controls input{min-width:32px;flex:1;margin:0;accent-color:#67e8f9;cursor:pointer}#sp-video-time{white-space:nowrap;font:.75rem ui-sans-serif,system-ui;font-variant-numeric:tabular-nums}#sp-root.sp-video-ui #sp-subtitle{margin-bottom:54px}
    @media(max-width:640px){#sp-actions{right:10px;top:10px;gap:8px}.sp-control{width:42px;height:42px}.sp-strip-item{width:80px;height:48px}}
  </style>
</head>
<body>
  <noscript><p style="color:#fff;padding:1rem">Bitte index.html in einem Browser mit aktiviertem JavaScript öffnen. / Open index.html in a browser with JavaScript enabled.</p></noscript>
  <main id="sp-root" class="sp-controls-hidden" tabindex="0" aria-label="${title}"${config.editor ? ' style="min-height:0"' : ""}>
    <div id="sp-stage">${config.editor && Array.isArray(config.slides) && !config.slides.length ? '<div class="sp-empty">Keine Slides vorhanden.</div>' : ""}</div><div id="sp-subtitle" class="sp-subtitle"></div>
    <div id="sp-actions">
      <a id="sp-download" class="sp-control sp-hidden" href="#" download aria-label="Original herunterladen" title="Original">↓</a>
      <button id="sp-share" class="${shareButtonClass}" type="button" aria-label="Share" title="Share">↗</button>
      <button id="sp-mute" class="${muteButtonClass}" type="button" aria-label="Musik ausschalten">♪</button>
      <button id="sp-fullscreen" class="sp-control" type="button" aria-label="Vollbild">⛶</button>
    </div>
    <div id="sp-video-controls" class="sp-hidden" role="group" aria-label="Videosteuerung">
      <button id="sp-video-play" type="button" aria-label="Video abspielen">▶</button>
      <input id="sp-video-position" type="range" min="0" max="0" step="0.1" value="0" aria-label="Videoposition">
      <output id="sp-video-time" for="sp-video-position">0:00</output>
      <button id="sp-video-mute" type="button" aria-label="Videoton einschalten">🔇</button>
      <button id="sp-video-gallery" type="button" aria-label="Bildübersicht" title="Bildübersicht">▦</button>
    </div>
    <nav id="sp-strip" class="sp-hidden" aria-label="Schnellnavigation"><div id="sp-strip-track"></div></nav>
    <section id="sp-gallery" class="sp-hidden" aria-label="Bildübersicht">
      <div id="sp-gallery-head"><div id="sp-gallery-title">Bildübersicht · Startbild auswählen</div><div style="display:flex;gap:8px;align-items:center"><button id="sp-download-all" type="button" class="sp-hidden" style="border:1px solid #64748b;border-radius:8px;background:#0f172a;color:#fff;padding:7px 11px;cursor:pointer">Download all</button><button id="sp-gallery-close" type="button">Schließen</button></div></div>
      <div id="sp-gallery-status" class="sp-hidden" style="margin:0 0 12px;color:#94a3b8;font-size:12px"></div>
      <div id="sp-gallery-grid"></div>
    </section>
    <audio id="sp-audio" preload="auto"></audio>
  </main>
  <script id="sp-data" type="application/json">${json}</script>
  ${config.offline || config.editor ? "" : `<script src="media/sp-client.js?v=${APP_VERSION}"></script>
  <script src="media/sp-analytics.js?v=${APP_VERSION}"></script>`}
  ${offlinePlayer ? `<script>${offlinePlayer.replace(/<\/script/gi, "<\\/script")}</script>` : `<script${scriptNonce ? ` nonce="${scriptNonce}"` : ""} src="${config.editor ? "/sp-static-player.js" : "media/sp-static-player.js"}?v=${playerVersion}"></script>`}
</body>
</html>`;
}

export type WebsiteExportOptions = {
  offlineWidth?: 1920 | 3840;
  /** Public site origin for shortcode/iframe examples, e.g. https://show.dirschl.com */
  siteBaseUrl?: string;
  /** WordPress origin for magic-link + analytics APIs, e.g. https://www.dirschl.com */
  wpApiBase?: string;
  /** Folder name inside the ZIP. Defaults to "{slug}-website". */
  folderName?: string;
  /** Persist ZIP into Downloads (desktop) or public exports. Default true. */
  saveToDownloads?: boolean;
  /** Keep temporary folder/zip for further processing (publish). Default false. */
  keepArtifacts?: boolean;
  /** Optional progress callback while media is converted. */
  onProgress?: (progress: WebsiteExportProgress) => void;
  /** Remote publish manifest – unchanged sources are skipped (no re-encode). */
  remoteManifest?: WebsiteManifest | null;
};

export type WebsiteExportResult = {
  url: string | null;
  previewUrl: string | null;
  savedPath: string | null;
  zipPath: string;
  folderPath: string;
  fileName: string;
  folderName: string;
  slug: string;
  shortcode: string;
  folderUrlExample: string;
  slideCount: number;
  trackCount: number;
  cleanup?: () => Promise<void>;
};

export async function exportShowToWebsiteBundle(
  show: WebExportShow,
  options: WebsiteExportOptions = {}
): Promise<WebsiteExportResult> {
  const slug = safeName(show.slug);
  const offlineWidth = options.offlineWidth;
  if (!offlineWidth && staticPublishRestriction(show)) {
    throw new Error("Für diese Show steht nur der Offline-HTML-Export zur Verfügung.");
  }
  const exportId = offlineWidth ? "offline-" + randomUUID() : Date.now() + "-web";
  const baseName = safeName(options.folderName || (offlineWidth ? `${slug}-offline-${offlineWidth}` : `${slug}-website`));
  const downloadsEnabled = !offlineWidth && Boolean(show.downloadsEnabled);
  const saveToDownloads = options.saveToDownloads !== false;
  const downloadsDir = saveToDownloads ? desktopDownloadsDir() : null;
  const exportRoot = await mkdtemp(join(tmpdir(), "slideshow-pro-web-"));
  const folderPath = join(exportRoot, baseName);
  const mediaPath = join(folderPath, "media");
  const downloadPath = join(folderPath, "download");
  await mkdir(mediaPath, { recursive: true });
  if (downloadsEnabled) {
    await mkdir(downloadPath, { recursive: true });
  }

  const ffmpeg = await resolveFfmpegPath();
  const slides: Array<Record<string, unknown>> = [];
  const accessMode = offlineWidth ? "public" : resolveAccessMode(show);
  const verifiedDownloads = Boolean(downloadsEnabled &&
    (show.downloadEmailVerification || accessMode === "token_email"));
  const galleryImages: Array<{
    src: string;
    thumb: string;
    width: number;
    height: number;
    caption: string;
  }> = [];
  let imageIndex = 0;
  let videoIndex = 0;
  const remoteManifest = options.remoteManifest || null;
  const reusedFiles: Record<string, ManifestFile> = {};
  const sourceByPath: Record<string, string> = {};

  const exportSlides = show.slides.filter((item) => item.approvalStatus !== "REJECTED");
  const exportTracks = show.tracks.filter((item) => item.approvalStatus !== "REJECTED");
  const exportTotal = Math.max(1, exportSlides.length + exportTracks.length);
  let exportDone = 0;
  const reportExport = (message: string, currentOverride?: number) => {
    const current = typeof currentOverride === "number" ? currentOverride : exportDone;
    options.onProgress?.({
      stage: "export",
      message,
      current,
      total: exportTotal,
      percent: Math.min(
        74,
        Math.max(1, Math.round((Math.max(current, exportDone) / exportTotal) * 74))
      )
    });
  };
  reportExport("Export wird vorbereitet…");

  const rememberSource = (relativePaths: string[], sourceHash: string) => {
    for (const relativePath of relativePaths) {
      sourceByPath[relativePath] = sourceHash;
    }
  };
  const usedDownloadStorageNames = new Set<string>();
  /**
   * Server path must be ASCII-safe (spaces/umlauts → 404 on many hosts).
   * Local save name stays the photographer original via `displayName`.
   */
  const packageDownloadNames = (rawName: string, hash: string, fallbackExt: string) => {
    const displayName = downloadSafeName(rawName);
    const extMatch = displayName.match(/\.[^.]+$/);
    const ext = (extMatch ? extMatch[0] : fallbackExt || ".bin").toLowerCase();
    const stemSource = extMatch ? displayName.slice(0, -extMatch[0].length) : displayName;
    const stem = makeWebSlug(stemSource || "original");
    let storageName = `${stem}-${hash.slice(0, 8)}${ext}`;
    let attempt = 0;
    while (usedDownloadStorageNames.has(storageName.toLowerCase())) {
      attempt += 1;
      storageName = `${stem}-${hash.slice(0, 8)}-${attempt}${ext}`;
    }
    usedDownloadStorageNames.add(storageName.toLowerCase());
    return { displayName, storageName };
  };

  const reuseRemote = (relativePaths: string[], sourceHash: string) => {
    if (!remoteManifest || !remoteFilesMatchSource(remoteManifest, relativePaths, sourceHash)) {
      return false;
    }
    Object.assign(reusedFiles, takeRemoteFiles(remoteManifest, relativePaths, sourceHash));
    rememberSource(relativePaths, sourceHash);
    return true;
  };

  for (const slide of exportSlides) {
    const subtitle = resolveSlideSubtitle(slide);
    const title = slide.customSubtitle?.trim() || shortenedFilename(slide.originalFileName || slide.asset?.originalFilename);
    const posterPath = slide.posterUrl ? publicUrlToStoredPath(slide.posterUrl) : null;
    const slideTiming = { durationMs: slide.durationMs || null, transitionMs: slide.transitionMs || null };
    if (slide.type === "VIDEO" && slide.youtubeId) {
      let thumb: string | null = null;
      if (posterPath && existsSync(posterPath)) {
        const hash = await hashFileSha256(posterPath);
        thumb = `media/youtube-${slide.youtubeId}-${hash.slice(0, 12)}.jpg`;
        if (!reuseRemote([thumb], hash)) {
          await copyFile(posterPath, join(folderPath, thumb));
          rememberSource([thumb], hash);
        }
      }
      slides.push(offlineWidth
        ? thumb ? { type: "IMAGE", src: thumb, thumb, fit: "cover", subtitle, ...slideTiming }
          : { type: "TEXT", text: YOUTUBE_OFFLINE_TEXT, subtitle, ...slideTiming }
        : { type: "VIDEO", youtubeId: slide.youtubeId, youtubeUrl: slide.youtubeUrl, thumb, subtitle, ...slideTiming });
      exportDone += 1;
      reportExport("YouTube-Folie vorbereitet");
      continue;
    }
    if (slide.type === "IMAGE" && slide.asset) {
      const nextImage = imageIndex + 1;
      reportExport(`Bild ${nextImage}/${exportTotal}: Web-Ableitung prüfen…`, nextImage - 1);
      const originalPath = publicUrlToStoredPath(slide.asset.originalUrl);
      const local4kPath = slide.asset.local4kUrl
        ? publicUrlToStoredPath(slide.asset.local4kUrl)
        : null;
      const webFhdPath = slide.asset.webFhdUrl
        ? publicUrlToStoredPath(slide.asset.webFhdUrl)
        : null;
      let thumb240Path = slide.asset.thumb240Url
        ? publicUrlToStoredPath(slide.asset.thumb240Url)
        : null;
      if (!thumb240Path && local4kPath) {
        thumb240Path = local4kPath.replace(/-4k(\.[^.]+)$/i, "-w240$1");
      }

      // Cropped 4K is already the work file — don't overwrite it with a fresh full-frame scale.
      let sourcePath: string | null = null;
      if (slide.cropApplied && local4kPath) {
        sourcePath = local4kPath;
      } else if (originalPath && local4kPath && webFhdPath && thumb240Path) {
        reportExport(`Bild ${nextImage}/${exportTotal}: skaliere für Web…`, nextImage - 1);
        const ensured = await ensureReadyImageDerivatives({
          originalPath,
          local4kPath,
          webFhdPath,
          thumb240Path
        });
        sourcePath = ensured.sourcePath;
      } else {
        sourcePath =
          local4kPath ||
          webFhdPath ||
          originalPath ||
          publicUrlToStoredPath(
            slide.asset.local4kUrl || slide.asset.webFhdUrl || slide.asset.originalUrl
          );
      }

      if (!sourcePath) {
        throw new Error(
          `Bilddatei fehlt für Export: ${subtitle || slide.asset.originalFilename || slide.id}`
        );
      }
      imageIndex += 1;
      reportExport(`Bild ${imageIndex}/${exportTotal}: JPEG-Varianten…`, imageIndex - 1);
      const sourceHash = await hashFileSha256(sourcePath);
      const stem = mediaStem("img", title || "bild", sourceHash);
      // JPEG only — bundled ffmpeg has no libwebp encoder.
      const jpegFileName = `${stem}.jpg`;
      const variantWidths = offlineWidth ? [] : [1920, 3840];
      const imageWidth = offlineWidth ?? 1920;
      const variantFileNames = variantWidths.map((width) => `${stem}-${width}.jpg`);
      const thumbFileName = `${stem}-thumb.jpg`;
      const relativePaths = [
        `media/${jpegFileName}`,
        ...variantFileNames.map((name) => `media/${name}`),
        `media/${thumbFileName}`
      ];
      const addGalleryImage = async (localExportPath?: string) => {
        if (offlineWidth || accessMode !== "public") return;
        const remoteSize = !localExportPath ? remoteManifest?.files[relativePaths[0]]?.imageSize : undefined;
        const knownSize = remoteSize && Number.isInteger(remoteSize.width) && Number.isInteger(remoteSize.height)
          && remoteSize.width > 0 && remoteSize.height > 0 ? remoteSize : undefined;
        const size = knownSize || await imageDimensions(localExportPath ?? sourcePath!);
        if (!size) return;
        const maxEdge = Math.max(size.width, size.height);
        const previewScale = 1920 / maxEdge;
        const scale = localExportPath || knownSize ? 1 : process.platform === "darwin" ? previewScale : Math.min(1, previewScale);
        galleryImages.push({
          src: relativePaths[0],
          thumb: `media/${thumbFileName}`,
          width: Math.max(1, Math.round(size.width * scale)),
          height: Math.max(1, Math.round(size.height * scale)),
          caption: subtitle
        });
      };
      const packageOriginal = async (): Promise<{
        path: string;
        bytes: number;
        fileName: string;
      } | null> => {
        if (!downloadsEnabled) return null;
        const packagedOriginalPath = publicUrlToStoredPath(slide.asset!.originalUrl);
        if (!packagedOriginalPath || !existsSync(packagedOriginalPath)) return null;
        await mkdir(downloadPath, { recursive: true });
        const originalHash = await hashFileSha256(packagedOriginalPath);
        const fallbackExt =
          (basename(packagedOriginalPath).match(/\.[^.]+$/) || [".bin"])[0];
        const { displayName, storageName } = packageDownloadNames(
          slide.asset!.originalFilename ||
            slide.originalFileName ||
            basename(packagedOriginalPath),
          originalHash,
          fallbackExt
        );
        const relative = `download/${storageName}`;
        await copyFile(packagedOriginalPath, join(downloadPath, storageName));
        rememberSource([relative], originalHash);
        const info = await stat(packagedOriginalPath);
        // path = stable ASCII URL; fileName = photographer original for local save/resume
        return { path: relative, bytes: info.size, fileName: displayName };
      };

      if (reuseRemote(relativePaths, sourceHash)) {
        await addGalleryImage();
        const original = await packageOriginal();
        slides.push({
          type: "IMAGE",
          src: `media/${jpegFileName}`,
          srcSet: variantFileNames.map((name, index) => `media/${name} ${variantWidths[index]}w`).join(", "),
          thumb: `media/${thumbFileName}`,
          original: original?.path || null,
          originalName: original?.fileName || null,
          originalBytes: original?.bytes || null,
          alt: title,
          subtitle,
          durationMs: slide.durationMs || null,
          transitionMs: slide.transitionMs || null
        });
        exportDone += 1;
        reportExport(`Bild ${imageIndex}/${exportTotal}: unverändert`, exportDone);
        continue;
      }

      await exportImageOrCache(
        sourcePath,
        sourceHash,
        `image-jpeg-${imageWidth}.jpg`,
        join(mediaPath, jpegFileName),
        imageWidth
      );

      await addGalleryImage(join(mediaPath, jpegFileName));

      const variantFiles: string[] = [];
      for (let index = 0; index < variantWidths.length; index += 1) {
        const width = variantWidths[index];
        const variantFileName = variantFileNames[index];
        reportExport(
          `Bild ${imageIndex}/${exportTotal}: ${width}px…`,
          imageIndex - 1
        );
        await exportImageOrCache(
          sourcePath,
          sourceHash,
          `image-jpeg-${width}.jpg`,
          join(mediaPath, variantFileName),
          width
        );
        variantFiles.push(`media/${variantFileName} ${width}w`);
      }

      reportExport(`Bild ${imageIndex}/${exportTotal}: Thumb…`, imageIndex - 1);
      await exportImageOrCache(
        sourcePath,
        sourceHash,
        "image-thumb-400.jpg",
        join(mediaPath, thumbFileName),
        400
      );

      rememberSource(relativePaths, sourceHash);
      {
        const original = await packageOriginal();
        slides.push({
          type: "IMAGE",
          src: `media/${jpegFileName}`,
          srcSet: variantFiles.join(", "),
          thumb: `media/${thumbFileName}`,
          original: original?.path || null,
          originalName: original?.fileName || null,
          originalBytes: original?.bytes || null,
          alt: title,
          subtitle,
          durationMs: slide.durationMs || null,
          transitionMs: slide.transitionMs || null
        });
      }
      exportDone += 1;
      reportExport(`Bild ${imageIndex}/${exportTotal}: fertig`, exportDone);
      continue;
    }

    if (slide.type === "VIDEO" && slide.asset) {
      reportExport(`Video ${videoIndex + 1} wird exportiert…`);
      const sourceUrl = slide.asset.local4kUrl || slide.asset.webFhdUrl || slide.asset.originalUrl;
      const sourcePath = publicUrlToStoredPath(sourceUrl);
      if (!sourcePath) {
        throw new Error(
          `Videodatei fehlt für Export: ${subtitle || slide.asset.originalFilename || slide.id}`
        );
      }
      videoIndex += 1;
      const sourceHash = await hashFileSha256(sourcePath);
      const stem = mediaStem("vid", title || "video", sourceHash);
      const fileName = `${stem}.mp4`;
      const videoRelative = `media/${fileName}`;
      const outputPath = join(mediaPath, fileName);
      const thumbSource = posterPath && existsSync(posterPath) ? posterPath : sourcePath;
      const thumbHash = await hashFileSha256(thumbSource);
      const thumbRelative = `media/${stem}-${thumbHash.slice(0, 12)}-thumb.jpg`;
      const videoUnchanged = reuseRemote([videoRelative], sourceHash);
      const thumbUnchanged = reuseRemote([thumbRelative], thumbHash);

      const videoWidth = offlineWidth ?? 1920;
      if (!videoUnchanged) await renderOrCache(
        ffmpeg,
        sourcePath,
        sourceHash,
        offlineWidth ? `video-offline-${videoWidth}-crf25.mp4` : "video-1920-crf25.mp4",
        outputPath,
        [
          "-y",
          "-i",
          sourcePath,
          "-vf",
          offlineWidth
            ? `scale='min(${videoWidth},iw)':'min(${videoWidth * 9 / 16},ih)':force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2`
            : "scale=1920:1080:force_original_aspect_ratio=decrease",
          "-c:v",
          "libx264",
          ...(offlineWidth ? ["-pix_fmt", "yuv420p"] : []),
          "-preset",
          "veryfast",
          "-crf",
          "25",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          outputPath
        ]
      );
      if (!thumbUnchanged) {
        const outputThumb = join(folderPath, thumbRelative);
        if (thumbSource !== sourcePath) {
          await copyFile(thumbSource, outputThumb);
        } else {
          await renderOrCache(ffmpeg, sourcePath, sourceHash, "video-thumb-400-q7.jpg", outputThumb, [
            "-y", "-i", sourcePath, "-map", "0:V:0", "-vf", "thumbnail,scale='min(400,iw)':-2:flags=lanczos",
            "-frames:v", "1", "-q:v", "7", "-map_metadata", "-1", outputThumb
          ]);
        }
      }
      rememberSource([videoRelative], sourceHash);
      rememberSource([thumbRelative], thumbHash);
      slides.push({
        type: "VIDEO", src: videoRelative, thumb: thumbRelative, subtitle, ...slideTiming
      });
      exportDone += 1;
      reportExport(`Video ${videoIndex} exportiert`);
      continue;
    }

    if (slide.type === "TEXT") {
      const textBlocks = Array.isArray((slide as { textBlocks?: unknown }).textBlocks)
        ? ((slide as { textBlocks: unknown[] }).textBlocks as unknown[])
        : [];
      slides.push({
        type: "TEXT",
        text: slide.textContent || "",
        html: slide.textHtml || null,
        css: slide.textCss || null,
        blocks: textBlocks,
        subtitle,
        durationMs: slide.durationMs || null,
        transitionMs: slide.transitionMs || null
      });
      exportDone += 1;
      reportExport("Textfolie exportiert");
    } else if (slide.type === "REDIRECT") {
      slides.push({
        type: "REDIRECT",
        text: slide.textContent || subtitle || "Weiter",
        url: slide.redirectUrl || "#",
        subtitle,
        durationMs: slide.durationMs || null,
        transitionMs: slide.transitionMs || null
      });
      exportDone += 1;
      reportExport("Linkfolie exportiert");
    } else {
      exportDone += 1;
    }
  }

  const tracks: Array<Record<string, unknown>> = [];
  let trackIndex = 0;
  for (const track of exportTracks) {
    reportExport(`Audio ${trackIndex + 1} wird exportiert…`);
    const sourceUrl = track.asset.webFhdUrl || track.asset.local4kUrl || track.asset.originalUrl;
    const sourcePath = publicUrlToStoredPath(sourceUrl);
    if (!sourcePath) {
      throw new Error(
        `Audiodatei fehlt für Export: ${track.title || track.asset.originalFilename || "unbekannt"}`
      );
    }
    trackIndex += 1;
    const sourceHash = await hashFileSha256(sourcePath);
    const fileName = `${mediaStem(
      "aud",
      track.title || track.asset.originalFilename || "audio",
      sourceHash
    )}.m4a`;
    const relativePaths = [`media/${fileName}`];
    const outputPath = join(mediaPath, fileName);

    if (reuseRemote(relativePaths, sourceHash)) {
      tracks.push({
        src: `media/${fileName}`,
        title: track.title || labelFromFile(track.asset.originalFilename),
        artist: track.artist || null
      });
      exportDone += 1;
      reportExport(`Audio ${trackIndex} unverändert (übersprungen)`);
      continue;
    }

    await renderOrCache(
      ffmpeg,
      sourcePath,
      sourceHash,
      "audio-aac-192k.m4a",
      outputPath,
      ["-y", "-i", sourcePath, "-vn", "-c:a", "aac", "-b:a", "192k", outputPath]
    );
    rememberSource(relativePaths, sourceHash);
    tracks.push({
      src: `media/${fileName}`,
      title: track.title || labelFromFile(track.asset.originalFilename),
      artist: track.artist || null
    });
    exportDone += 1;
    reportExport(`Audio ${trackIndex} exportiert`);
  }

  if (!slides.length) throw new Error("The show does not contain exportable slides");

  reportExport("Player-Dateien werden geschrieben…");

  const branded = withBrandDefaults(show);
  let brandLogo: string | null = null;
  if (branded.brandLogoUrl) {
    const packagedPublic = process.env.SLIDESHOW_RESOURCES_PATH
      ? join(process.env.SLIDESHOW_RESOURCES_PATH, "standalone", "public")
      : join(process.cwd(), "public");
    const defaultLogoPath = join(packagedPublic, "brand", "slideshow-pro-logo.png");
    const logoPath =
      branded.brandLogoUrl === DEFAULT_BRAND_LOGO_URL && existsSync(defaultLogoPath)
        ? defaultLogoPath
        : publicUrlToStoredPath(branded.brandLogoUrl);
    if (logoPath && existsSync(logoPath)) {
      const ext = (basename(logoPath).match(/\.[^.]+$/) || [".png"])[0].toLowerCase();
      const logoName = `brand-logo${ext}`;
      await copyFile(logoPath, join(mediaPath, logoName));
      brandLogo = `media/${logoName}`;
    }
  }

  let watermarkUrl: string | null = null;
  if (show.watermarkUrl) {
    const watermarkPath = publicUrlToStoredPath(show.watermarkUrl);
    if (watermarkPath && existsSync(watermarkPath)) {
      const ext = (basename(watermarkPath).match(/\.[^.]+$/) || [".png"])[0].toLowerCase();
      const watermarkName = `watermark${ext}`;
      await copyFile(watermarkPath, join(mediaPath, watermarkName));
      watermarkUrl = `media/${watermarkName}`;
    }
  }

  let ogImageRelative: string | null = null;
  if (show.ogImageUrl) {
    const ogPath = publicUrlToStoredPath(show.ogImageUrl);
    if (ogPath && existsSync(ogPath)) {
      const ogName = "og-image.jpg";
      try {
        await exportJpeg(ogPath, join(mediaPath, ogName), 1200);
      } catch {
        await copyFile(ogPath, join(mediaPath, ogName));
      }
      ogImageRelative = `media/${ogName}`;
    }
  }

  const mediaGate =
    !offlineWidth && Boolean(show.accessToken) && accessRequiresToken(accessMode)
      ? {
          enabled: true,
          accessToken: show.accessToken
        }
      : { enabled: false as const };

  const siteBaseForOg = (options.siteBaseUrl || "").replace(/\/+$/, "");
  const wpApiBase = offlineWidth ? null : (options.wpApiBase || options.siteBaseUrl || "").replace(/\/+$/, "") || null;
  const publicFolderBase = siteBaseForOg ? `${siteBaseForOg}/${slug}` : null;
  const ogImageAbsolute = ogImageRelative
    ? publicFolderBase
      ? `${publicFolderBase}/${ogImageRelative}`
      : ogImageRelative
    : DEFAULT_OG_IMAGE_ABSOLUTE_URL;

  const subtitleStyle = resolveSubtitleRenderStyle(show);
  const config = {
    title: show.title,
    description: show.description || null,
    seoTitle: show.seoTitle || show.title,
    seoDescription: show.seoDescription || show.description || null,
    ogImageUrl: ogImageAbsolute,
    slug,
    defaultSlideMs: show.defaultSlideMs,
    transitionMs: show.transitionMs,
    blendMode: show.blendMode === "SOFT" ? "SOFT" : "HARD",
    loopEnabled: show.loopEnabled,
    mutedByDefault: show.mutedByDefault,
    audioEnabled: Boolean(show.audioEnabled),
    blurEdges: Boolean(show.blurEdges),
    subtitlesEnabled: show.subtitlesEnabled !== false && !subtitleStyle.hidden,
    subtitleStyle: show.subtitleCss?.trim() ? subtitleStyleToReactStyle(subtitleStyle) : undefined,
    downloadsEnabled,
    downloadEmailVerification: !offlineWidth && Boolean(show.downloadEmailVerification),
    shareEnabled: !offlineWidth && Boolean(show.shareEnabled),
    seoIndex: !offlineWidth && accessMode === "public" && Boolean(show.seoIndex),
    brandLogo,
    brandHtml: branded.brandHtml || defaultBrandHtml("en"),
    brandLink: branded.brandLinkUrl || null,
    watermarkUrl,
    watermarkX: Number(show.watermarkX ?? 0.85),
    watermarkY: Number(show.watermarkY ?? 0.85),
    watermarkScale: Number(show.watermarkScale ?? 0.18),
    watermarkOpacity: Number(show.watermarkOpacity ?? 1),
    publicEnabled: accessMode === "public",
    accessMode,
    accessToken: mediaGate.enabled ? mediaGate.accessToken : null,
    mediaGate: mediaGate.enabled,
    wpApiBase,
    offline: Boolean(offlineWidth),
    analyticsProtocol: offlineWidth ? 0 : 1,
    slides,
    tracks
  };
  const packagedPublic = process.env.SLIDESHOW_RESOURCES_PATH
    ? join(process.env.SLIDESHOW_RESOURCES_PATH, "standalone", "public")
    : join(process.cwd(), "public");
  const clientCandidates = [
    join(packagedPublic, "sp-client.js"),
    join(process.cwd(), "public", "sp-client.js"),
    join(process.cwd(), "lib", "export-client-runtime.js")
  ];
  const clientSource = clientCandidates.find((candidate) => existsSync(candidate));
  if (!offlineWidth && clientSource) {
    await copyFile(clientSource, join(mediaPath, "sp-client.js"));
  }
  const playerPath = [join(packagedPublic, "sp-static-player.js"), join(process.cwd(), "public", "sp-static-player.js")].find(existsSync);
  if (!playerPath) throw new Error("Missing website player asset: sp-static-player.js");
  const offlinePlayer = offlineWidth ? await readFile(playerPath, "utf8") : undefined;
  if (offlineWidth && !offlinePlayer?.trim()) throw new Error("The offline player asset is empty");
  const playerAssets = offlineWidth ? [] : ["sp-analytics.js", "sp-static-player.js"];
  for (const asset of playerAssets) {
    const source = [join(packagedPublic, asset), join(process.cwd(), "public", asset)].find(existsSync);
    if (!source) throw new Error(`Missing website player asset: ${asset}`);
    await copyFile(source, join(mediaPath, asset));
  }
  const playerConfig = verifiedDownloads
    ? {
        ...config,
        slides: slides.map(({ original, originalName, originalBytes, ...slide }) => ({
          ...slide,
          protectedOriginal: Boolean(original)
        }))
      }
    : config;
  // Re-publishing a player fix within the same app version must invalidate cached scripts.
  const playerVersion = offlineWidth ? APP_VERSION : APP_VERSION + "-" + (await hashFileSha256(playerPath)).slice(0, 10);
  await writeFile(join(folderPath, "index.html"), staticPlayerHtml(show, playerConfig, offlinePlayer, undefined, playerVersion), "utf8");
  await writeFile(join(folderPath, "show.json"), JSON.stringify(config, null, 2), "utf8");
  if (!offlineWidth) {
    if (accessMode === "public") {
      await writeFile(join(folderPath, "gallery.json"), JSON.stringify({
        version: 1,
        slug,
        images: galleryImages
      }, null, 2), "utf8");
    }
    await writeFile(join(mediaPath, ".htaccess"), "Options -Indexes\n", "utf8");
    if (downloadsEnabled) {
      await mkdir(downloadPath, { recursive: true });
      await writeFile(
        join(downloadPath, ".htaccess"),
        verifiedDownloads ? "Options -Indexes\nRequire all denied\n" : `# Original downloads — allow direct download (no hotlink block).
<IfModule mod_headers.c>
    Header set Content-Disposition "attachment"
</IfModule>
Options -Indexes
`,
        "utf8"
      );
    }
    await writeFile(
      join(folderPath, ".htaccess"),
      `Options -Indexes
DirectoryIndex index.html
${verifiedDownloads ? '<FilesMatch "^(show|manifest)[.]json$">\nRequire all denied\n</FilesMatch>\n' : ""}`,
      "utf8"
    );
    const manifest = await buildManifestFromFolder(folderPath, slug, reusedFiles);
    for (const [relativePath, sourceHash] of Object.entries(sourceByPath)) {
      const entry = manifest.files[relativePath];
      if (!entry) continue;
      manifest.files[relativePath] = { ...entry, source: sourceHash };
    }
    // Ensure reused remote entries keep their source fingerprint.
    for (const [relativePath, entry] of Object.entries(reusedFiles)) {
      manifest.files[relativePath] = entry;
    }
    // Keep the encoder's exact dimensions when a later publish reuses the JPEG.
    for (const { src, width, height } of galleryImages) {
      if (manifest.files[src]) manifest.files[src] = { ...manifest.files[src], imageSize: { width, height } };
    }
    await writeFile(join(folderPath, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  }

  const siteBase =
    (options.siteBaseUrl || "https://shows.example.org").replace(/\/+$/, "") || "https://shows.example.org";
  // Prefer subdomain-style hosting ({base}/{slug}/), not wp-content/uploads.
  const folderUrlExample = `${siteBase}/${baseName}/`;
  const escapedTitle = show.title.replace(/"/g, "&quot;");
  const accessQuery =
    mediaGate.enabled && mediaGate.accessToken
      ? `&access=${encodeURIComponent(String(mediaGate.accessToken))}`
      : "";
  const accessAttr =
    mediaGate.enabled && mediaGate.accessToken
      ? ` access="${String(mediaGate.accessToken).replace(/"/g, "&quot;")}"`
      : "";
  const shortcode = `[slideshow_pro slug="${slug}" hero="yes" title="${escapedTitle}"${accessAttr}]`;
  const iframeCode = `<div class="slideshow-pro-frame" style="position:relative;width:100%;aspect-ratio:16/9;overflow:hidden;background:#000;">
  <iframe
    src="${folderUrlExample}index.html?fit=cover&controls=0${accessQuery}"
    title="${escapedTitle}"
    style="position:absolute;inset:0;display:block;width:100%;height:100%;border:0;background:#000;"
    loading="eager"
    allow="autoplay; fullscreen; clipboard-write"
  ></iframe>
</div>
<style>
.slideshow-pro-frame.is-fullscreen{position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;max-width:none!important;aspect-ratio:auto!important;z-index:2147483646!important;background:#000!important;margin:0!important;border:0!important;border-radius:0!important;transform:none!important;filter:none!important;opacity:1!important}
.slideshow-pro-frame.is-fullscreen iframe{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;border:0!important;background:#000!important}
html.slideshow-pro-fs-active{overflow:hidden!important}
html.slideshow-pro-fs-active body *{visibility:hidden!important;pointer-events:none!important}
html.slideshow-pro-fs-active .slideshow-pro-frame.is-fullscreen,html.slideshow-pro-fs-active .slideshow-pro-frame.is-fullscreen *{visibility:visible!important;pointer-events:auto!important}
html.slideshow-pro-fs-active #wpadminbar{display:none!important}
html.slideshow-pro-fs-active.admin-bar,html.admin-bar.slideshow-pro-fs-active,html.slideshow-pro-fs-active.admin-bar body,html.admin-bar.slideshow-pro-fs-active body{margin-top:0!important;padding-top:0!important}
</style>
<script>
(function(){function findFrame(source){var frames=document.querySelectorAll(".slideshow-pro-frame iframe");for(var i=0;i<frames.length;i++){if(frames[i].contentWindow===source)return frames[i].closest(".slideshow-pro-frame")}return null}function sync(){document.documentElement.classList.toggle("slideshow-pro-fs-active",!!document.querySelector(".slideshow-pro-frame.is-fullscreen"))}function ping(){try{window.dispatchEvent(new Event("resize"))}catch(_e){}}function ack(source,active){try{source&&source.postMessage({type:"slideshow-pro-fullscreen-host",active:!!active},"*")}catch(_e){}}window.addEventListener("message",function(event){var data=event&&event.data;if(!data||data.type!=="slideshow-pro-fullscreen")return;var frame=findFrame(event.source);if(!frame)return;if(data.active){frame.classList.add("is-fullscreen");document.documentElement.classList.add("slideshow-pro-fs-active")}else{frame.classList.remove("is-fullscreen")}sync();ping();window.setTimeout(ping,50);ack(event.source,!!data.active)})})();
</script>`;
  if (offlineWidth) {
    await writeFile(
      join(folderPath, "README.txt"),
      "ZIP vollständig entpacken und index.html im Browser öffnen. Den Ordner media neben index.html lassen.\n",
      "utf8"
    );
  } else {
    await writeFile(join(folderPath, "SHORTCODE.txt"), `${shortcode}\n`, "utf8");
    await writeFile(join(folderPath, "DIVI-IFRAME.html"), `${iframeCode}\n`, "utf8");
    await writeFile(
      join(folderPath, "README.txt"),
      `DIRSCHL Slideshow Pro Website-Export\n\nEnthaltene Bildgrößen: 4K (3840), 1920 und Vorschau.${
        show.downloadsEnabled ? " Originale sind enthalten (Downloads aktiv)." : " Originale sind nicht enthalten."
      }\n\n1. Mit dem WordPress-Plugin „DIRSCHL Slideshow Pro“ und dem Publish-Button in der App veröffentlichen, oder den Ordner manuell hochladen.\n2. WordPress-Shortcode:\n\n${shortcode}\n\nAlternativ kann der Inhalt aus DIVI-IFRAME.html direkt in ein Divi-Code-Modul eingefügt werden.\n`,
      "utf8"
    );
  }

  const zipName = `${baseName}.zip`;
  let zipPath = join(exportRoot, zipName);
  const reportZip = (message: string, percent: number) => {
    options.onProgress?.({ stage: "export", message, current: exportTotal, total: exportTotal, percent });
  };
  if (offlineWidth) reportZip("ZIP wird gepackt…", 76);
  let lastZipPercent = 76;
  await zipDirectory(folderPath, zipPath, baseName, offlineWidth ? (processed, total) => {
    const percent = total > 0 ? Math.min(96, 76 + Math.floor(20 * processed / total)) : 76;
    if (percent > lastZipPercent) {
      lastZipPercent = percent;
      reportZip("ZIP wird gepackt…", percent);
    }
  } : undefined, Boolean(offlineWidth));
  if (offlineWidth) reportZip("ZIP wird gespeichert…", 98);

  let publicUrl: string | null = null;
  let previewUrl: string | null = null;
  let savedPath: string | null = null;

  if (downloadsDir) {
    const downloadZipPath = await uniqueDownloadPath(downloadsDir, zipName);
    const { copyFile } = await import("fs/promises");
    await copyFile(zipPath, downloadZipPath);
    savedPath = downloadZipPath;
    zipPath = downloadZipPath;
  } else if (saveToDownloads) {
    const exportStorage = offlineWidth ? getOfflineExportRoot() : join(getRuntimeStorageRoot(), "exports");
    const publicRoot = join(exportStorage, show.id, exportId);
    await mkdir(publicRoot, { recursive: true });
    const { copyFile, cp } = await import("fs/promises");
    const publicZip = join(publicRoot, zipName);
    await copyFile(zipPath, publicZip);
    await cp(folderPath, join(publicRoot, baseName), { recursive: true });
    publicUrl = `/exports/${show.id}/${exportId}/${zipName}`;
    previewUrl = `/exports/${show.id}/${exportId}/${baseName}/index.html`;
    zipPath = publicZip;
  }

  const cleanup = async () => {
    await rm(exportRoot, { recursive: true, force: true });
  };

  if (!options.keepArtifacts) {
    await cleanup();
  }

  return {
    url: publicUrl,
    previewUrl,
    savedPath,
    zipPath: options.keepArtifacts ? zipPath : savedPath || zipPath,
    folderPath: options.keepArtifacts ? folderPath : "",
    fileName: basename(savedPath || zipPath),
    folderName: baseName,
    slug,
    shortcode: offlineWidth ? "" : shortcode,
    folderUrlExample: offlineWidth ? "" : folderUrlExample,
    slideCount: slides.length,
    trackCount: tracks.length,
    cleanup: options.keepArtifacts ? cleanup : undefined
  };
}
