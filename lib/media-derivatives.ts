import { copyFile, readdir, rename, rm, unlink } from "fs/promises";
import { basename, dirname, extname, join, relative } from "path";
import { buildImageDerivatives, toPublicPath } from "@/lib/media-pipeline";
import {
  derivativeFilenames,
  isOriginalMediaFilename,
  makeWebSlug,
  slideDisplayTitle
} from "@/lib/media-names";
import { renderImageCrop4k } from "@/lib/image-crop";
import { getRuntimeStorageRoot, publicUrlToStoredPath } from "@/lib/runtime-storage";
import { getShowById } from "@/lib/slideshow-store";

type SlideAssetLike = {
  id: string;
  type: string;
  customSubtitle?: string | null;
  useFileNameSubtitle?: boolean;
  originalFileName?: string | null;
  cropApplied?: boolean;
  cropX?: number;
  cropY?: number;
  cropZoom?: number;
  asset?: {
    originalFilename?: string | null;
    originalUrl?: string | null;
    local4kUrl?: string | null;
    webFhdUrl?: string | null;
    thumb240Url?: string | null;
  } | null;
};

function uploadRoot() {
  return join(getRuntimeStorageRoot(), "uploads");
}

function stripQuery(url: string) {
  return url.split(/[?#]/, 1)[0];
}

async function safeUnlink(path: string) {
  try {
    await unlink(path);
  } catch {
    // ignore missing files
  }
}

async function moveOrCopy(fromPath: string, toPath: string) {
  if (fromPath === toPath) return;
  try {
    await rename(fromPath, toPath);
  } catch {
    await copyFile(fromPath, toPath);
    await safeUnlink(fromPath);
  }
}

async function listFilesRecursive(dir: string): Promise<string[]> {
  const results: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listFilesRecursive(full)));
    } else {
      results.push(full);
    }
  }
  return results;
}

/**
 * Rebuild/rename 4k/fhd/w240 (and crop-4k if needed) using the slugified title.
 * Never renames or deletes the original file.
 */
export async function rewriteSlideDerivativesForTitle(
  slide: SlideAssetLike,
  nextTitle: string
): Promise<{
  local4kUrl: string;
  webFhdUrl: string;
  thumb240Url: string | null;
  storageSlug: string;
} | null> {
  if (slide.type !== "IMAGE" && slide.type !== "VIDEO") return null;
  const originalUrl = slide.asset?.originalUrl;
  if (!originalUrl) return null;

  const originalPath = publicUrlToStoredPath(stripQuery(originalUrl));
  if (!originalPath) return null;

  const targetDir = dirname(originalPath);
  const extension = extname(originalPath) || ".jpg";
  const storageSlug = makeWebSlug(nextTitle || "asset");
  const names = derivativeFilenames(storageSlug, extension);

  const local4kPath = join(targetDir, names.local4k);
  const webFhdPath = join(targetDir, names.webFhd);
  const thumb240Path = join(targetDir, names.thumb240);

  const previousLocal4k = slide.asset?.local4kUrl
    ? publicUrlToStoredPath(stripQuery(slide.asset.local4kUrl))
    : null;
  const previousFhd = slide.asset?.webFhdUrl
    ? publicUrlToStoredPath(stripQuery(slide.asset.webFhdUrl))
    : null;
  const previousThumb = slide.asset?.thumb240Url
    ? publicUrlToStoredPath(stripQuery(slide.asset.thumb240Url))
    : null;

  // Prefer renaming existing derivatives (fast). Fall back to rebuilding from original.
  const isImage = slide.type === "IMAGE";
  const canReuse =
    previousLocal4k &&
    previousFhd &&
    (previousThumb || !isImage) &&
    previousLocal4k !== originalPath &&
    !basename(previousLocal4k).includes("-crop-4k");

  if (canReuse && previousLocal4k && previousFhd) {
    await moveOrCopy(previousLocal4k, local4kPath);
    await moveOrCopy(previousFhd, webFhdPath);
    if (isImage && previousThumb) await moveOrCopy(previousThumb, thumb240Path);
  } else if (isImage) {
    await buildImageDerivatives(originalPath, local4kPath, webFhdPath, thumb240Path);
  } else {
    await copyFile(originalPath, local4kPath);
    await copyFile(originalPath, webFhdPath);
  }

  let local4kUrl = toPublicPath(local4kPath) || stripQuery(originalUrl);
  const webFhdUrl = toPublicPath(webFhdPath) || local4kUrl;
  const thumb240Url = isImage ? toPublicPath(thumb240Path) || local4kUrl : null;

  if (slide.type === "IMAGE" && slide.cropApplied) {
    const cropped = await renderImageCrop4k({
      originalUrl: stripQuery(originalUrl),
      crop: {
        x: Number(slide.cropX) || 0.5,
        y: Number(slide.cropY) || 0.5,
        zoom: Number(slide.cropZoom) || 1
      },
      outputFileName: names.crop4k
    });
    local4kUrl = cropped.local4kUrl;
  }

  const keep = new Set(
    [local4kPath, webFhdPath, isImage ? thumb240Path : null, publicUrlToStoredPath(stripQuery(local4kUrl)), originalPath]
      .filter(Boolean)
      .map((path) => String(path))
  );

  for (const previous of [previousLocal4k, previousFhd, previousThumb]) {
    if (!previous || keep.has(previous)) continue;
    if (previous === originalPath) continue;
    if (isOriginalMediaFilename(basename(previous))) continue;
    await safeUnlink(previous);
  }

  const files = await listFilesRecursive(targetDir);
  const referenced = new Set(
    [local4kUrl, webFhdUrl, thumb240Url, originalUrl]
      .map((url) => url && publicUrlToStoredPath(stripQuery(url)))
      .filter(Boolean)
      .map((path) => String(path))
  );
  referenced.add(originalPath);

  for (const file of files) {
    if (referenced.has(file)) continue;
    if (file === originalPath) continue;
    if (isOriginalMediaFilename(basename(file))) continue;
    await safeUnlink(file);
  }

  return {
    local4kUrl,
    webFhdUrl,
    thumb240Url,
    storageSlug
  };
}

export async function updateSlideTitleAndDerivatives(
  slide: SlideAssetLike,
  customSubtitle: string | null,
  useFileNameSubtitle: boolean
) {
  const nextTitle = slideDisplayTitle({
    customSubtitle,
    useFileNameSubtitle,
    originalFileName: slide.originalFileName,
    assetOriginalFilename: slide.asset?.originalFilename
  });

  const previousTitle = slideDisplayTitle({
    customSubtitle: slide.customSubtitle,
    useFileNameSubtitle: slide.useFileNameSubtitle,
    originalFileName: slide.originalFileName,
    assetOriginalFilename: slide.asset?.originalFilename
  });

  const previousSlug = makeWebSlug(previousTitle || "asset");
  const nextSlug = makeWebSlug(nextTitle || "asset");

  if (previousSlug === nextSlug) {
    return null;
  }

  return rewriteSlideDerivativesForTitle(slide, nextTitle || "asset");
}

/**
 * Delete unreferenced derivative files for a show. Originals are never deleted.
 */
export async function cleanupOrphanDerivatives(showId: string) {
  const show = await getShowById(showId);
  if (!show) {
    throw new Error("Show not found");
  }

  const referenced = new Set<string>();
  const protectOriginals = new Set<string>();

  for (const slide of show.slides) {
    const urls = [
      slide.asset?.originalUrl,
      slide.asset?.local4kUrl,
      slide.asset?.webFhdUrl,
      slide.asset?.thumb240Url,
      slide.posterUrl
    ];
    for (const url of urls) {
      if (!url) continue;
      const path = publicUrlToStoredPath(stripQuery(url));
      if (!path) continue;
      referenced.add(path);
      if (url === slide.asset?.originalUrl) {
        protectOriginals.add(path);
      }
    }
  }

  for (const track of show.tracks) {
    const urls = [
      track.asset?.originalUrl,
      track.asset?.local4kUrl,
      track.asset?.webFhdUrl,
      track.asset?.coverUrl,
      track.asset?.coverThumbUrl
    ];
    for (const url of urls) {
      if (!url || typeof url !== "string" || !url.startsWith("/uploads/")) continue;
      const path = publicUrlToStoredPath(stripQuery(url));
      if (!path) continue;
      referenced.add(path);
      if (url === track.asset?.originalUrl) {
        protectOriginals.add(path);
      }
    }
  }

  const showDir = join(uploadRoot(), showId);
  const files = await listFilesRecursive(showDir);
  let deleted = 0;
  let keptOriginals = 0;
  let keptReferenced = 0;

  for (const file of files) {
    const name = basename(file);
    if (protectOriginals.has(file) || isOriginalMediaFilename(name)) {
      keptOriginals += 1;
      continue;
    }
    if (referenced.has(file)) {
      keptReferenced += 1;
      continue;
    }
    await safeUnlink(file);
    deleted += 1;
  }

  let removedDirs = 0;
  try {
    const items = await readdir(showDir, { withFileTypes: true });
    for (const item of items) {
      if (!item.isDirectory()) continue;
      const dir = join(showDir, item.name);
      const remaining = await listFilesRecursive(dir);
      if (remaining.length === 0) {
        await rm(dir, { recursive: true, force: true });
        removedDirs += 1;
      }
    }
  } catch {
    // ignore
  }

  return {
    scanned: files.length,
    deleted,
    keptOriginals,
    keptReferenced,
    removedDirs
  };
}

/**
 * When a slide is intentionally deleted, remove its upload item folder entirely
 * (including original). Only called from deleteSlide API.
 */
export async function deleteSlideUploadFolder(originalUrl: string | null | undefined) {
  if (!originalUrl) return;
  const originalPath = publicUrlToStoredPath(stripQuery(originalUrl));
  if (!originalPath) return;
  const itemDir = dirname(originalPath);
  const root = uploadRoot();
  const rel = relative(root, itemDir);
  if (!rel || rel.startsWith("..")) return;
  if (rel.split(/[\\/]/).length < 2) return;
  await rm(itemDir, { recursive: true, force: true });
}
