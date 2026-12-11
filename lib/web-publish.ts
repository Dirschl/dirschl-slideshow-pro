import { prepareManagedShow } from "@/lib/managed-publish";
import { securePublishTarget, staticPublishRestriction } from "@/lib/publish-safety";
import { resolveAccessMode } from "@/lib/access-policy";
import { readFile, writeFile } from "fs/promises";
import { basename, join } from "path";
import { exportShowToWebsiteBundle, type WebsiteExportResult } from "@/lib/web-export";
import {
  buildManifestFromFolder,
  diffManifests,
  formatBytes,
  omitManifestFiles,
  zipSelectedFiles,
  type WebsiteManifest
} from "@/lib/web-manifest";

export type PublishTarget = {
  siteUrl: string;
  apiKey: string;
  /** Managed show host (e.g. https://show.dirschl.com). */
  showPublicBaseUrl?: string;
  publisherId?: string;
};

export type PublishProgress = {
  stage: "export" | "compare" | "upload" | "originals" | "finalize" | "show_ready" | "done";
  message: string;
  current?: number;
  total?: number;
  percent: number;
  uploadedFiles?: number;
  skippedFiles?: number;
  deletedFiles?: number;
  uploadBytes?: number;
  folderUrl?: string;
  shortcode?: string;
  originalsPending?: number;
  originalsDone?: number;
};

export type PublishResult = {
  export: Omit<WebsiteExportResult, "cleanup" | "zipPath" | "folderPath">;
  folderUrl: string;
  shortcode: string;
  remote: Record<string, unknown>;
  uploadedFiles: number;
  skippedFiles: number;
  deletedFiles: number;
  uploadBytes: number;
  originalsUploaded: number;
  originalsSkipped: number;
  mode: "show-host" | "wordpress-zip";
};

/** Original media under download/ — exclude tiny helper files from the heavy originals phase. */
function isOriginalMediaPath(relativePath: string) {
  if (!relativePath.startsWith("download/")) return false;
  const name = relativePath.slice("download/".length);
  if (!name || name.includes("/")) return false;
  if (name === ".htaccess" || name.startsWith(".")) return false;
  return true;
}

const SHOW_UPLOAD_CONCURRENCY = 3;

function fetchPublishEndpoint(url: string, init: RequestInit) {
  return fetch(url, { ...init, redirect: "error" });
}

async function parseJsonResponse(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return { message: raw };
  }
}

function errorMessage(payload: Record<string, unknown>, fallback: string) {
  return (
    (typeof payload.message === "string" && payload.message) ||
    (typeof payload.error === "string" && payload.error) ||
    fallback
  );
}

function buildPartialManifest(
  full: WebsiteManifest,
  includePaths: Set<string>
): WebsiteManifest {
  const files: WebsiteManifest["files"] = {};
  for (const [path, meta] of Object.entries(full.files)) {
    if (includePaths.has(path)) files[path] = meta;
  }
  return {
    version: 1,
    slug: full.slug,
    updatedAt: new Date().toISOString(),
    files
  };
}

function showHostEndpoint(showBase: string, action: string, query?: Record<string, string>) {
  const url = new URL(`${showBase}/_sp/`);
  url.searchParams.set("action", action);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

async function fetchManifestFromShowHost(
  showBase: string,
  apiKey: string,
  slug: string
): Promise<WebsiteManifest | null> {
  const response = await fetchPublishEndpoint(showHostEndpoint(showBase, "manifest", { slug }), {
    method: "GET",
    headers: { "X-Slideshow-Pro-Key": apiKey }
  });
  if (response.status === 404) return null;
  const payload = await parseJsonResponse(response);
  if (!response.ok) throw new Error(errorMessage(payload, "Show-Host: Manifest nicht verfügbar"));
  if (!payload.exists) return null;
  const manifest = payload.manifest;
  if (!manifest || typeof manifest !== "object") return null;
  return manifest as WebsiteManifest;
}

/** Batch filesystem check on show-host (requires show-host ≥ 1.1.0). */
async function verifyPathsOnShowHost(options: {
  showBase: string;
  apiKey: string;
  slug: string;
  paths: string[];
}): Promise<{ supported: boolean; missing: string[] }> {
  if (options.paths.length === 0) return { supported: true, missing: [] };

  const response = await fetchPublishEndpoint(showHostEndpoint(options.showBase, "verify"), {
    method: "POST",
    headers: {
      "X-Slideshow-Pro-Key": options.apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ slug: options.slug, paths: options.paths })
  });
  const payload = await parseJsonResponse(response);

  // Older show-host builds return unknown_action / 404.
  if (response.status === 404 || payload.error === "unknown_action") {
    return { supported: false, missing: [] };
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(errorMessage(payload, "Show-Host: API-Schlüssel ungültig"));
    }
    return { supported: false, missing: [] };
  }
  if (payload.ok !== true) return { supported: false, missing: [] };

  const missing = Array.isArray(payload.missing)
    ? payload.missing.filter((path): path is string => typeof path === "string")
    : [];
  return { supported: true, missing };
}

/** Public HEAD probe when verify is unavailable. Missing index.html → treat all as missing. */
async function findMissingViaPublicHead(options: {
  publicUrl: string;
  slug: string;
  paths: string[];
}): Promise<string[]> {
  const { publicUrl, slug, paths } = options;
  if (paths.length === 0) return [];

  const missing: string[] = [];
  await mapPool(paths, 8, async (relativePath) => {
    const url = `${publicUrl}/${slug}/${relativePath.split("/").map(encodeURIComponent).join("/")}`;
    try {
      const response = await fetch(url, { method: "HEAD", redirect: "follow" });
      if (response.status === 404) {
        missing.push(relativePath);
        return;
      }
      // Some hosts reject HEAD — fall back to a tiny ranged GET.
      if (response.status === 405) {
        const getResponse = await fetch(url, {
          method: "GET",
          headers: { Range: "bytes=0-0" },
          redirect: "follow"
        });
        if (getResponse.status === 404) missing.push(relativePath);
      }
    } catch {
      // Network blip: do not force re-upload on transient errors.
    }
  });

  if (paths.includes("index.html") && missing.includes("index.html")) {
    return paths.slice();
  }
  return missing;
}

/**
 * Drop remote-manifest entries for files that are not actually on disk.
 * Prevents "unchanged" skips after a manual delete / partial wipe.
 */
async function reconcileRemoteManifest(options: {
  remote: WebsiteManifest | null;
  showBase: string;
  publicUrl: string;
  apiKey: string;
  slug: string;
}): Promise<{ remote: WebsiteManifest | null; missingCount: number; mode: "verify" | "head" | "none" }> {
  const { remote, showBase, publicUrl, apiKey, slug } = options;
  if (!remote?.files || Object.keys(remote.files).length === 0) {
    return { remote, missingCount: 0, mode: "none" };
  }

  const paths = Object.keys(remote.files);
  const verified = await verifyPathsOnShowHost({ showBase, apiKey, slug, paths });

  let missing: string[];
  let mode: "verify" | "head" | "none";
  if (verified.supported) {
    missing = verified.missing;
    mode = "verify";
  } else {
    missing = await findMissingViaPublicHead({ publicUrl, slug, paths });
    mode = "head";
  }

  if (missing.length === 0) return { remote, missingCount: 0, mode };
  return {
    remote: omitManifestFiles(remote, missing),
    missingCount: missing.length,
    mode
  };
}

async function fetchManifestFromWordPress(
  siteUrl: string,
  apiKey: string,
  slug: string
): Promise<WebsiteManifest | null> {
  const endpoint = `${siteUrl}/wp-json/slideshow-pro/v1/manifest?slug=${encodeURIComponent(slug)}`;
  const response = await fetchPublishEndpoint(endpoint, {
    method: "GET",
    headers: { "X-Slideshow-Pro-Key": apiKey }
  });
  if (response.status === 404) return null;
  const payload = await parseJsonResponse(response);
  if (!response.ok) {
    if (response.status === 404 || response.status === 501) return null;
    throw new Error(errorMessage(payload, `Manifest konnte nicht geladen werden (${response.status})`));
  }
  if (!payload.exists) return null;
  const manifest = payload.manifest;
  if (!manifest || typeof manifest !== "object") return null;
  return manifest as WebsiteManifest;
}

async function putFileToShowHost(options: {
  showBase: string;
  apiKey: string;
  slug: string;
  relativePath: string;
  folderPath: string;
}) {
  const bytes = await readFile(join(options.folderPath, options.relativePath));
  const form = new FormData();
  form.set("slug", options.slug);
  form.set("path", options.relativePath);
  form.set(
    "file",
    new File([new Uint8Array(bytes)], basename(options.relativePath), {
      type: "application/octet-stream"
    })
  );
  const response = await fetchPublishEndpoint(showHostEndpoint(options.showBase, "put"), {
    method: "POST",
    headers: { "X-Slideshow-Pro-Key": options.apiKey },
    body: form
  });
  const payload = await parseJsonResponse(response);
  if (!response.ok) {
    throw new Error(
      errorMessage(payload, `Upload fehlgeschlagen (${options.relativePath}, ${response.status})`)
    );
  }
  return payload;
}

async function commitShowHost(options: {
  showBase: string;
  apiKey: string;
  slug: string;
  title: string;
  manifest: WebsiteManifest;
  deletePaths: string[];
}) {
  const response = await fetchPublishEndpoint(showHostEndpoint(options.showBase, "commit"), {
    method: "POST",
    headers: {
      "X-Slideshow-Pro-Key": options.apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      slug: options.slug,
      title: options.title,
      manifest: options.manifest,
      delete: options.deletePaths
    })
  });
  const payload = await parseJsonResponse(response);
  if (!response.ok) {
    throw new Error(errorMessage(payload, `Commit fehlgeschlagen (${response.status})`));
  }
  return payload;
}

async function mapPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
) {
  let next = 0;
  const runners = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}

class SyncHttpError extends Error {
  status: number;
  payload: Record<string, unknown>;
  constructor(status: number, payload: Record<string, unknown>, message: string) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function postSyncZip(options: {
  siteUrl: string;
  apiKey: string;
  slug: string;
  title: string;
  manifest: WebsiteManifest;
  deletePaths: string[];
  zipBytes: Buffer;
  zipName: string;
}): Promise<Record<string, unknown>> {
  const form = new FormData();
  form.set("slug", options.slug);
  form.set("title", options.title);
  form.set("manifest", JSON.stringify(options.manifest));
  form.set("delete", JSON.stringify(options.deletePaths));
  form.set(
    "file",
    new File([new Uint8Array(options.zipBytes)], options.zipName, { type: "application/zip" })
  );

  const response = await fetchPublishEndpoint(`${options.siteUrl}/wp-json/slideshow-pro/v1/sync`, {
    method: "POST",
    headers: { "X-Slideshow-Pro-Key": options.apiKey },
    body: form
  });

  const payload = await parseJsonResponse(response);
  if (!response.ok) {
    throw new SyncHttpError(
      response.status,
      payload,
      errorMessage(payload, `Sync fehlgeschlagen (${response.status})`)
    );
  }
  return payload;
}

async function publishViaShowHost(options: {
  show: Parameters<typeof exportShowToWebsiteBundle>[0];
  apiKey: string;
  showBase: string;
  publicUrl: string;
  exported: WebsiteExportResult;
  localManifest: WebsiteManifest;
  remoteManifest: WebsiteManifest | null;
  register: () => Promise<string>;
  report: (progress: PublishProgress) => void;
}): Promise<PublishResult> {
  const {
    show,
    apiKey,
    showBase,
    publicUrl,
    exported,
    localManifest,
    remoteManifest,
    register,
    report
  } = options;

  const fullDiff = diffManifests(localManifest, remoteManifest);
  const showUpload = fullDiff.upload.filter((path) => !isOriginalMediaPath(path));
  const originalUpload = fullDiff.upload.filter((path) => isOriginalMediaPath(path));
  const showUploadBytes = showUpload.reduce(
    (sum, path) => sum + (localManifest.files[path]?.size || 0),
    0
  );
  const originalUploadBytes = originalUpload.reduce(
    (sum, path) => sum + (localManifest.files[path]?.size || 0),
    0
  );

  const phase1Paths = new Set(
    Object.keys(localManifest.files).filter((path) => !originalUpload.includes(path))
  );
  const phase1Manifest = buildPartialManifest(localManifest, phase1Paths);
  const phase1Diff = diffManifests(phase1Manifest, remoteManifest);

  report({
    stage: "compare",
    message: `Direkt auf Show-Host: ${showUpload.length} Show-Dateien · ${originalUpload.length} Originale`,
    percent: 60,
    uploadedFiles: showUpload.length + originalUpload.length,
    skippedFiles: fullDiff.unchanged.length,
    deletedFiles: fullDiff.delete.length,
    uploadBytes: showUploadBytes + originalUploadBytes,
    originalsPending: originalUpload.length
  });

  let uploadedShow = 0;
  // Install protection before publishing controls or accepting any originals.
  const verified = show.downloadsEnabled && (show.downloadEmailVerification || resolveAccessMode(show) === "token_email");
  const priorityPaths = verified
    ? ["download/.htaccess", ".htaccess", "show.json"]
    : ["show.json"];
  const priorityUploads = priorityPaths.filter((path) => showUpload.includes(path));
  for (const relativePath of priorityUploads) {
    await putFileToShowHost({ showBase, apiKey, slug: exported.slug, relativePath, folderPath: exported.folderPath });
    uploadedShow += 1;
  }
  await mapPool(showUpload.filter((path) => !priorityUploads.includes(path)), SHOW_UPLOAD_CONCURRENCY, async (relativePath) => {
    await putFileToShowHost({
      showBase,
      apiKey,
      slug: exported.slug,
      relativePath,
      folderPath: exported.folderPath
    });
    uploadedShow += 1;
    report({
      stage: "upload",
      message: `Show ${uploadedShow}/${showUpload.length}: ${relativePath}`,
      percent: 60 + Math.round((uploadedShow / Math.max(1, showUpload.length)) * 16),
      current: uploadedShow,
      total: showUpload.length,
      uploadedFiles: uploadedShow,
      skippedFiles: fullDiff.unchanged.length,
      uploadBytes: showUploadBytes,
      originalsPending: originalUpload.length
    });
  });

  await commitShowHost({
    showBase,
    apiKey,
    slug: exported.slug,
    title: show.title,
    manifest: phase1Manifest,
    deletePaths: phase1Diff.delete
  });

  const folderUrl = `${publicUrl}/${exported.slug}/`;
  const shortcode = await register();

  report({
    stage: "show_ready",
    message:
      originalUpload.length > 0
        ? `Show online — lade noch ${originalUpload.length} Originale (${formatBytes(originalUploadBytes)})…`
        : "Show online",
    percent: originalUpload.length > 0 ? 78 : 96,
    uploadedFiles: showUpload.length,
    skippedFiles: fullDiff.unchanged.length,
    deletedFiles: phase1Diff.delete.length,
    uploadBytes: showUploadBytes,
    folderUrl,
    shortcode,
    originalsPending: originalUpload.length,
    originalsDone: 0
  });

  let originalsUploaded = 0;
  let publishedPaths = new Set(phase1Paths);

  if (originalUpload.length > 0) {
    for (let index = 0; index < originalUpload.length; index += 1) {
      const relativePath = originalUpload[index];
      const size = localManifest.files[relativePath]?.size || 0;
      report({
        stage: "originals",
        message: `Original ${index + 1}/${originalUpload.length}: ${basename(relativePath)} (${formatBytes(size)})…`,
        percent: 78 + Math.round(((index + 0.5) / originalUpload.length) * 18),
        current: index,
        total: originalUpload.length,
        uploadedFiles: showUpload.length + index,
        folderUrl,
        shortcode,
        originalsPending: originalUpload.length - index,
        originalsDone: index
      });

      await putFileToShowHost({
        showBase,
        apiKey,
        slug: exported.slug,
        relativePath,
        folderPath: exported.folderPath
      });
      publishedPaths.add(relativePath);
      originalsUploaded += 1;

      // Commit progress every file so interrupted uploads stay resumable via manifest.
      const progressiveManifest = buildPartialManifest(localManifest, publishedPaths);
      await commitShowHost({
        showBase,
        apiKey,
        slug: exported.slug,
        title: show.title,
        manifest: progressiveManifest,
        deletePaths: []
      });

      report({
        stage: "originals",
        message: `Originale ${originalsUploaded}/${originalUpload.length} hochgeladen`,
        percent: 78 + Math.round((originalsUploaded / originalUpload.length) * 18),
        current: originalsUploaded,
        total: originalUpload.length,
        uploadedFiles: showUpload.length + originalsUploaded,
        folderUrl,
        shortcode,
        originalsPending: originalUpload.length - originalsUploaded,
        originalsDone: originalsUploaded
      });
    }

    await writeFile(
      join(exported.folderPath, "manifest.json"),
      JSON.stringify(localManifest, null, 2),
      "utf8"
    );
    await commitShowHost({
      showBase,
      apiKey,
      slug: exported.slug,
      title: show.title,
      manifest: localManifest,
      deletePaths: []
    });
  }

  report({
    stage: "finalize",
    message: "Veröffentlichung wird abgeschlossen…",
    percent: 98,
    folderUrl,
    shortcode,
    originalsDone: originalsUploaded,
    originalsPending: 0
  });

  const { cleanup: _cleanup, zipPath: _zipPath, folderPath: _folderPath, ...rest } = exported;
  const result: PublishResult = {
    export: { ...rest, shortcode, folderUrlExample: folderUrl },
    folderUrl,
    shortcode,
    remote: { shortcode, folder_url: folderUrl },
    uploadedFiles: showUpload.length + originalsUploaded,
    skippedFiles: fullDiff.unchanged.length,
    deletedFiles: fullDiff.delete.length,
    uploadBytes: showUploadBytes + originalUploadBytes,
    originalsUploaded,
    originalsSkipped: fullDiff.unchanged.filter((path) => isOriginalMediaPath(path)).length,
    mode: "show-host"
  };

  report({
    stage: "done",
    message:
      originalsUploaded > 0
        ? `Fertig (Show-Host): Show online, ${originalsUploaded} Originale`
        : `Fertig (Show-Host): ${showUpload.length} Dateien, ${fullDiff.unchanged.length} übersprungen`,
    percent: 100,
    uploadedFiles: result.uploadedFiles,
    skippedFiles: result.skippedFiles,
    deletedFiles: result.deletedFiles,
    uploadBytes: result.uploadBytes,
    folderUrl,
    shortcode,
    originalsDone: originalsUploaded,
    originalsPending: 0
  });

  return result;
}

/** Legacy ZIP sync through WordPress (fallback when /_sp/ is missing). */
async function publishViaWordPressZip(options: {
  show: Parameters<typeof exportShowToWebsiteBundle>[0];
  siteUrl: string;
  apiKey: string;
  exported: WebsiteExportResult;
  localManifest: WebsiteManifest;
  remoteManifest: WebsiteManifest | null;
  report: (progress: PublishProgress) => void;
}): Promise<PublishResult> {
  const { show, siteUrl, apiKey, exported, localManifest, remoteManifest, report } = options;

  const fullDiff = diffManifests(localManifest, remoteManifest);
  const showUpload = fullDiff.upload.filter((path) => !isOriginalMediaPath(path));
  const originalUpload = fullDiff.upload.filter((path) => isOriginalMediaPath(path));
  const showUploadBytes = showUpload.reduce(
    (sum, path) => sum + (localManifest.files[path]?.size || 0),
    0
  );
  const originalUploadBytes = originalUpload.reduce(
    (sum, path) => sum + (localManifest.files[path]?.size || 0),
    0
  );

  const phase1Paths = new Set(
    Object.keys(localManifest.files).filter((path) => !originalUpload.includes(path))
  );
  const phase1Manifest = buildPartialManifest(localManifest, phase1Paths);
  const phase1Diff = diffManifests(phase1Manifest, remoteManifest);

  report({
    stage: "upload",
    message: "Show-Host nicht gefunden — Fallback ZIP über WordPress…",
    percent: 64,
    originalsPending: originalUpload.length
  });

  await writeFile(
    join(exported.folderPath, "manifest.json"),
    JSON.stringify(phase1Manifest, null, 2),
    "utf8"
  );
  const deltaZipPath = join(exported.folderPath, "..", `${exported.slug}-delta-show.zip`);
  const showZipPaths = Array.from(
    new Set([...phase1Diff.upload.filter((path) => !isOriginalMediaPath(path)), "manifest.json"])
  );
  await zipSelectedFiles(exported.folderPath, showZipPaths, deltaZipPath);
  const showZipBytes = await readFile(deltaZipPath);

  let payload: Record<string, unknown>;
  try {
    payload = await postSyncZip({
      siteUrl,
      apiKey,
      slug: exported.slug,
      title: show.title,
      manifest: phase1Manifest,
      deletePaths: phase1Diff.delete,
      zipBytes: showZipBytes,
      zipName: `${exported.slug}-delta-show.zip`
    });
  } catch (error) {
    if (!(error instanceof SyncHttpError) || error.status !== 404) throw error;
    report({ stage: "upload", message: "Plugin ohne Sync – vollständiges ZIP…", percent: 70 });
    const fullForm = new FormData();
    fullForm.set("slug", exported.slug);
    fullForm.set("title", show.title);
    await writeFile(
      join(exported.folderPath, "manifest.json"),
      JSON.stringify(localManifest, null, 2),
      "utf8"
    );
    const fullZip = await readFile(exported.zipPath);
    fullForm.set(
      "file",
      new File([new Uint8Array(fullZip)], exported.fileName, { type: "application/zip" })
    );
    const fullResponse = await fetchPublishEndpoint(`${siteUrl}/wp-json/slideshow-pro/v1/publish`, {
      method: "POST",
      headers: { "X-Slideshow-Pro-Key": apiKey },
      body: fullForm
    });
    payload = await parseJsonResponse(fullResponse);
    if (!fullResponse.ok) {
      throw new Error(errorMessage(payload, `Publish fehlgeschlagen (${fullResponse.status})`));
    }
  }

  const folderUrl =
    (typeof payload.folder_url === "string" && payload.folder_url) || exported.folderUrlExample;
  const shortcode =
    (typeof payload.shortcode === "string" && payload.shortcode) || exported.shortcode;

  report({
    stage: "show_ready",
    message:
      originalUpload.length > 0
        ? `Show online — Originale folgen (${originalUpload.length})…`
        : "Show online",
    percent: originalUpload.length > 0 ? 78 : 96,
    folderUrl,
    shortcode,
    originalsPending: originalUpload.length,
    originalsDone: 0
  });

  let originalsUploaded = 0;
  let publishedPaths = new Set(phase1Paths);
  let remoteAfter = phase1Manifest;

  for (let index = 0; index < originalUpload.length; index += 1) {
    const relativePath = originalUpload[index];
    publishedPaths.add(relativePath);
    const batchManifest = buildPartialManifest(localManifest, publishedPaths);
    await writeFile(
      join(exported.folderPath, "manifest.json"),
      JSON.stringify(batchManifest, null, 2),
      "utf8"
    );
    const zipPath = join(exported.folderPath, "..", `${exported.slug}-orig-${index + 1}.zip`);
    await zipSelectedFiles(exported.folderPath, [relativePath, "manifest.json"], zipPath);
    const zipBytes = await readFile(zipPath);
    const batchDiff = diffManifests(batchManifest, remoteAfter);

    report({
      stage: "originals",
      message: `Original ${index + 1}/${originalUpload.length}: ${basename(relativePath)}`,
      percent: 78 + Math.round(((index + 1) / Math.max(1, originalUpload.length)) * 18),
      current: index + 1,
      total: originalUpload.length,
      folderUrl,
      shortcode,
      originalsDone: index,
      originalsPending: originalUpload.length - index
    });

    await postSyncZip({
      siteUrl,
      apiKey,
      slug: exported.slug,
      title: show.title,
      manifest: batchManifest,
      deletePaths: batchDiff.delete,
      zipBytes,
      zipName: `${exported.slug}-orig-${index + 1}.zip`
    });
    originalsUploaded += 1;
    remoteAfter = batchManifest;
  }

  if (originalUpload.length > 0) {
    await writeFile(
      join(exported.folderPath, "manifest.json"),
      JSON.stringify(localManifest, null, 2),
      "utf8"
    );
    const finalZipPath = join(exported.folderPath, "..", `${exported.slug}-final-manifest.zip`);
    await zipSelectedFiles(exported.folderPath, ["manifest.json"], finalZipPath);
    await postSyncZip({
      siteUrl,
      apiKey,
      slug: exported.slug,
      title: show.title,
      manifest: localManifest,
      deletePaths: [],
      zipBytes: await readFile(finalZipPath),
      zipName: `${exported.slug}-final-manifest.zip`
    });
  }

  const { cleanup: _c, zipPath: _z, folderPath: _f, ...rest } = exported;
  const result: PublishResult = {
    export: { ...rest, shortcode, folderUrlExample: folderUrl },
    folderUrl,
    shortcode,
    remote: payload,
    uploadedFiles: showUpload.length + originalsUploaded,
    skippedFiles: fullDiff.unchanged.length,
    deletedFiles: fullDiff.delete.length,
    uploadBytes: showUploadBytes + originalUploadBytes,
    originalsUploaded,
    originalsSkipped: fullDiff.unchanged.filter((path) => isOriginalMediaPath(path)).length,
    mode: "wordpress-zip"
  };

  report({
    stage: "done",
    message: `Fertig (WP-ZIP): ${result.uploadedFiles} Dateien`,
    percent: 100,
    folderUrl,
    shortcode,
    uploadedFiles: result.uploadedFiles,
    skippedFiles: result.skippedFiles,
    originalsDone: originalsUploaded,
    originalsPending: 0
  });

  return result;
}

export async function publishShowToWordPress(
  show: Parameters<typeof exportShowToWebsiteBundle>[0],
  target: PublishTarget,
  onProgress?: (progress: PublishProgress) => void
): Promise<PublishResult> {
  const usesShowHost = Boolean(target.showPublicBaseUrl?.trim());
  if ((!usesShowHost && staticPublishRestriction(show)) || (show.downloadsEnabled && show.downloadEmailVerification)) {
    throw new Error("Diese Zugriffseinstellung benötigt einen Show-Host mit passender Serverprüfung.");
  }

  const siteUrl = securePublishTarget(target.siteUrl);
  const apiKey = target.apiKey.trim();
  if (!apiKey) throw new Error("API-Schlüssel fehlt");

  const report = (progress: PublishProgress) => onProgress?.(progress);
  const slug = show.slug;

  report({ stage: "compare", message: "Prüfe die Veröffentlichungsberechtigung…", percent: 2 });
  const managed = usesShowHost ? await prepareManagedShow(show, target, "publish") : null;
  let remoteManifest = managed
    ? await fetchManifestFromShowHost(managed.host, managed.apiKey, slug)
    : await fetchManifestFromWordPress(siteUrl, apiKey, slug).catch(() => null);

  if (managed && remoteManifest) {
    const reconciled = await reconcileRemoteManifest({
      remote: remoteManifest,
      showBase: managed.host,
      publicUrl: managed.host,
      apiKey: managed.apiKey,
      slug
    });
    remoteManifest = reconciled.remote;
    if (reconciled.missingCount > 0) {
      report({
        stage: "compare",
        message: `Manifest bereinigt: ${reconciled.missingCount} fehlende Dateien erneut hochladen (${reconciled.mode})`,
        percent: 5
      });
    }
  }

  report({
    stage: "compare",
    message: remoteManifest
      ? `Manifest: ${Object.keys(remoteManifest.files || {}).length} Dateien`
      : "Kein Manifest — vollständiger Upload nötig",
    percent: 5
  });

  // The host gates every file. The same credential-free player bundle works in either visibility mode.
  const bundleShow = managed ? {
    ...show,
    accessMode: "public",
    publicEnabled: true,
    accessToken: null,
    slides: show.slides.filter((slide) => (slide.approvalStatus || "APPROVED") === "APPROVED"),
    tracks: show.tracks.filter((track) => (track.approvalStatus || "APPROVED") === "APPROVED")
  } : show;
  const exported = await exportShowToWebsiteBundle(bundleShow, {
    siteBaseUrl: managed?.host || siteUrl,
    wpApiBase: siteUrl,
    folderName: slug,
    saveToDownloads: false,
    keepArtifacts: true,
    remoteManifest,
    onProgress: (progress) => {
      report({
        stage: "export",
        message: progress.message,
        current: progress.current,
        total: progress.total,
        percent: Math.max(6, Math.min(55, progress.percent))
      });
    }
  });

  try {
    report({
      stage: "compare",
      message: "Vergleiche lokale Dateien…",
      percent: 58
    });

    let localManifest: WebsiteManifest;
    try {
      const raw = await readFile(join(exported.folderPath, "manifest.json"), "utf8");
      localManifest = JSON.parse(raw) as WebsiteManifest;
    } catch {
      localManifest = await buildManifestFromFolder(exported.folderPath, exported.slug);
      await writeFile(
        join(exported.folderPath, "manifest.json"),
        JSON.stringify(localManifest, null, 2),
        "utf8"
      );
    }

    if (managed) {
      return await publishViaShowHost({
        show,
        apiKey: managed.apiKey,
        showBase: managed.host,
        publicUrl: managed.host,
        exported,
        localManifest,
        remoteManifest,
        register: managed.register,
        report
      });
    }

    return await publishViaWordPressZip({
      show,
      siteUrl,
      apiKey,
      exported,
      localManifest,
      remoteManifest,
      report
    });
  } finally {
    if (exported.cleanup) {
      await exported.cleanup();
    }
  }
}
