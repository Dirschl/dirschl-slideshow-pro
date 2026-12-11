import { basename, extname } from "path";

/** Keep a readable original filename while making it safe for the filesystem. */
export function sanitizeOriginalFilename(name: string) {
  const base = basename(name || "upload.bin").normalize("NFC").trim();
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "upload.bin";
}

/** Web-safe, readable slug for derived variants and website export. */
export function makeWebSlug(value: string) {
  return (
    value
      .normalize("NFC")
      .replace(/Ä/g, "Ae")
      .replace(/Ö/g, "Oe")
      .replace(/Ü/g, "Ue")
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "")
      .toLowerCase()
      .slice(0, 96) || "asset"
  );
}

export function labelFromFilename(name: string | null | undefined) {
  if (!name) return "";
  return basename(name).replace(/\.[^./\\]+$/u, "").trim();
}

export function slideDisplayTitle(input: {
  customSubtitle?: string | null;
  useFileNameSubtitle?: boolean;
  originalFileName?: string | null;
  assetOriginalFilename?: string | null;
}) {
  const custom = input.customSubtitle?.trim();
  if (custom) return custom;
  if (input.useFileNameSubtitle === false) return "";
  return labelFromFilename(input.originalFileName || input.assetOriginalFilename || "");
}

export function isOriginalMediaFilename(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.includes("-original.")) return true;
  if (/-4k\./i.test(filename)) return false;
  if (/-fhd\./i.test(filename)) return false;
  if (/-w240\./i.test(filename)) return false;
  if (/-crop-4k\./i.test(filename)) return false;
  if (/-cover-/i.test(filename)) return false;
  // Bare upload name without derivative suffix → treat as original.
  return true;
}

export function derivativeFilenames(slug: string, extension: string) {
  const ext = extension.startsWith(".") ? extension : `.${extension}`;
  return {
    local4k: `${slug}-4k${ext}`,
    webFhd: `${slug}-fhd${ext}`,
    thumb240: `${slug}-w240${ext}`,
    crop4k: `${slug}-crop-4k.jpg`
  };
}

export function stripExtension(filename: string) {
  return filename.slice(0, filename.length - extname(filename).length);
}
