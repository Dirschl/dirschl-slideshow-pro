import { execFile } from "child_process";
import { promisify } from "util";
import { parse } from "exifr";
import { resolveFfprobePath } from "@/lib/ffmpeg-tools";

function asTitle(value: unknown): string | null {
  if (typeof value === "string") return value.trim().slice(0, 1000) || null;
  if (Array.isArray(value)) {
    const defaultTitle = value.find((item) => item?.lang === "x-default");
    return asTitle(defaultTitle ?? value[0]);
  }
  if (value && typeof value === "object" && "value" in value) return asTitle(value.value);
  return null;
}

export async function readMediaTitle(path: string, type: string) {
  if (type === "IMAGE") {
    try {
      const metadata = await parse(path, { xmp: true, iptc: true, gps: false, mergeOutput: false });
      return asTitle(metadata?.dc?.title ?? metadata?.xmp?.dc?.title ?? metadata?.xmp?.title)
        || asTitle(metadata?.iptc?.ObjectName)
        || asTitle(metadata?.ifd0?.XPTitle)
        || asTitle(metadata?.ifd0?.ImageDescription);
    } catch {
      return null;
    }
  }

  if (type === "VIDEO") {
    try {
      const { stdout } = await promisify(execFile)(await resolveFfprobePath(), [
        "-v", "error", "-protocol_whitelist", "file", "-show_entries", "format_tags=title",
        "-of", "json", path
      ], { timeout: 10000, windowsHide: true });
      const tags = JSON.parse(stdout).format?.tags || {};
      return asTitle(Object.entries(tags).find(([key]) => key.toLowerCase() === "title")?.[1]);
    } catch {
      return null;
    }
  }
  return null;
}
