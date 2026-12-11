import { access, mkdir } from "fs/promises";
import { extname, join } from "path";

export function desktopDownloadsDir() {
  const value = process.env.SLIDESHOW_DOWNLOAD_DIR?.trim();
  return value || null;
}

export async function uniqueDownloadPath(directory: string, fileName: string) {
  await mkdir(directory, { recursive: true });
  const direct = join(directory, fileName);
  try {
    await access(direct);
  } catch {
    return direct;
  }

  const extension = extname(fileName);
  const stem = extension ? fileName.slice(0, -extension.length) : fileName;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return join(directory, `${stem}-${stamp}${extension}`);
}
