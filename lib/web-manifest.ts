import { createHash } from "crypto";
import { createReadStream, createWriteStream } from "fs";
import { readdir, stat } from "fs/promises";
import { join, relative } from "path";
// Archiver 7 is CommonJS; its current DefinitelyTyped package omits the default export.
// @ts-expect-error CommonJS default import is provided at runtime through esModuleInterop.
import archiver from "archiver";

export type ManifestFile = {
  sha256: string;
  size: number;
  /** SHA-256 of the local source media. Used to skip re-encode/re-upload. */
  source?: string;
  imageSize?: { width: number; height: number };
};

export type WebsiteManifest = {
  version: 1;
  slug: string;
  updatedAt: string;
  files: Record<string, ManifestFile>;
};

export type ManifestDiff = {
  upload: string[];
  delete: string[];
  unchanged: string[];
  uploadBytes: number;
};

const MANIFEST_FILE = "manifest.json";

export function isManifestPath(relativePath: string) {
  return relativePath === MANIFEST_FILE;
}

export async function hashFile(filePath: string): Promise<ManifestFile> {
  const info = await stat(filePath);
  const hash = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve());
  });
  return { sha256: hash.digest("hex"), size: info.size };
}

export async function hashFileSha256(filePath: string): Promise<string> {
  const hashed = await hashFile(filePath);
  return hashed.sha256;
}

async function walkFiles(folderPath: string): Promise<string[]> {
  const results: string[] = [];
  async function walk(dir: string) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      const relativePath = relative(folderPath, full).split("\\").join("/");
      if (!relativePath || relativePath.startsWith("..")) continue;
      results.push(relativePath);
    }
  }
  await walk(folderPath);
  return results.sort();
}

export async function buildManifestFromFolder(
  folderPath: string,
  slug: string,
  extras: Record<string, ManifestFile> = {}
): Promise<WebsiteManifest> {
  const files: Record<string, ManifestFile> = { ...extras };
  for (const relativePath of await walkFiles(folderPath)) {
    if (isManifestPath(relativePath)) continue;
    files[relativePath] = await hashFile(join(folderPath, relativePath));
  }
  return {
    version: 1,
    slug,
    updatedAt: new Date().toISOString(),
    files
  };
}

export function remoteFilesMatchSource(
  remote: WebsiteManifest | null | undefined,
  relativePaths: string[],
  sourceHash: string
) {
  if (!remote) return false;
  return relativePaths.every((relativePath) => {
    const entry = remote.files[relativePath];
    return Boolean(entry?.source && entry.source === sourceHash);
  });
}

export function takeRemoteFiles(
  remote: WebsiteManifest,
  relativePaths: string[],
  sourceHash: string
): Record<string, ManifestFile> {
  const files: Record<string, ManifestFile> = {};
  for (const relativePath of relativePaths) {
    const entry = remote.files[relativePath];
    if (!entry) continue;
    files[relativePath] = { ...entry, source: sourceHash };
  }
  return files;
}

function sameFile(local: ManifestFile, remote: ManifestFile | undefined) {
  if (!remote) return false;
  if (local.source && remote.source && local.source === remote.source) return true;
  return local.sha256 === remote.sha256 && local.size === remote.size;
}

export function diffManifests(
  local: WebsiteManifest,
  remote: WebsiteManifest | null
): ManifestDiff {
  const remoteFiles = remote?.files || {};
  const upload: string[] = [];
  const unchanged: string[] = [];
  let uploadBytes = 0;

  for (const [path, meta] of Object.entries(local.files)) {
    const remoteMeta = remoteFiles[path];
    if (sameFile(meta, remoteMeta)) {
      unchanged.push(path);
    } else {
      upload.push(path);
      uploadBytes += meta.size;
    }
  }

  const deletePaths: string[] = [];
  for (const path of Object.keys(remoteFiles)) {
    if (!local.files[path]) deletePaths.push(path);
  }

  return {
    upload: upload.sort(),
    delete: deletePaths.sort(),
    unchanged: unchanged.sort(),
    uploadBytes
  };
}

/** Drop paths from a remote manifest (e.g. listed but missing on disk). */
export function omitManifestFiles(
  remote: WebsiteManifest | null,
  missingPaths: string[]
): WebsiteManifest | null {
  if (!remote || missingPaths.length === 0) return remote;
  const drop = new Set(missingPaths);
  const files: WebsiteManifest["files"] = {};
  for (const [path, meta] of Object.entries(remote.files || {})) {
    if (!drop.has(path)) files[path] = meta;
  }
  if (Object.keys(files).length === 0) return null;
  return {
    ...remote,
    files
  };
}

export async function zipSelectedFiles(
  folderPath: string,
  relativePaths: string[],
  targetZipPath: string
) {
  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(targetZipPath);
    const archive = archiver("zip", { zlib: { level: 6 } });
    output.once("close", resolve);
    output.once("error", reject);
    archive.once("error", reject);
    archive.pipe(output);
    for (const relativePath of relativePaths) {
      archive.file(join(folderPath, relativePath), { name: relativePath });
    }
    void archive.finalize();
  });
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
