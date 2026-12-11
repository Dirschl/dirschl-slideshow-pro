import { execFile } from "child_process";
import { existsSync } from "fs";
import { resolveFfmpegPath, resolveFfprobePath } from "@/lib/ffmpeg-tools";

function runImageTool(file: string, args: string[]) {
  return new Promise<string | null>((resolve) => {
    execFile(file, args, { timeout: 60_000, windowsHide: true }, (error, stdout) => {
      resolve(error ? null : stdout);
    });
  });
}

async function convertJpeg(sourcePath: string, targetPath: string, filter: string) {
  const ffmpeg = await resolveFfmpegPath().catch(() => null);
  if (!ffmpeg) return false;
  const output = await runImageTool(ffmpeg, [
    "-v", "error", "-y", "-i", sourcePath, "-vf", filter,
    "-frames:v", "1", "-q:v", "2", targetPath
  ]);
  return output !== null && existsSync(targetPath);
}

export async function scaleJpeg(sourcePath: string, targetPath: string, maxEdge: number) {
  if (process.platform === "darwin") {
    const output = await runImageTool("sips", [
      "-s", "format", "jpeg", "-Z", String(maxEdge), sourcePath, "--out", targetPath
    ]);
    if (output !== null && existsSync(targetPath)) return true;
  }
  return convertJpeg(sourcePath, targetPath, `scale='min(${maxEdge},iw)':'min(${maxEdge},ih)':force_original_aspect_ratio=decrease`);
}

export async function coverJpeg(sourcePath: string, targetPath: string, width: number, height: number) {
  return convertJpeg(sourcePath, targetPath, `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`);
}

export async function imageDimensions(sourcePath: string) {
  const ffprobe = await resolveFfprobePath().catch(() => null);
  if (!ffprobe) return null;
  const output = await runImageTool(ffprobe, [
    "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
    "-of", "csv=p=0:s=x", sourcePath
  ]);
  const match = /^(\d+)x(\d+)\s*$/.exec(output ?? "");
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width && height ? { width, height } : null;
}
