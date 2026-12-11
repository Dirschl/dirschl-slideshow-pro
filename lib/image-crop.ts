import { execFile } from "child_process";
import { basename, dirname, join } from "path";
import { resolveFfmpegPath } from "@/lib/ffmpeg-tools";
import { publicUrlToStoredPath } from "@/lib/runtime-storage";

export type ImageCropSettings = {
  x: number;
  y: number;
  zoom: number;
};

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function runExec(file: string, args: string[]) {
  return new Promise<{ ok: boolean; stderr: string }>((resolve) => {
    execFile(file, args, (error, _stdout, stderr) => {
      resolve({
        ok: !error,
        stderr: String(stderr || error?.message || "")
      });
    });
  });
}

export async function renderImageCrop4k(input: {
  originalUrl: string;
  crop: ImageCropSettings;
  /** Optional override, e.g. slugified `{title}-crop-4k.jpg`. */
  outputFileName?: string;
}) {
  const originalPath = publicUrlToStoredPath(input.originalUrl);
  if (!originalPath) {
    throw new Error("Original image is outside the managed upload storage");
  }

  const x = clamp(Number(input.crop.x), 0, 1);
  const y = clamp(Number(input.crop.y), 0, 1);
  const zoom = clamp(Number(input.crop.zoom), 1, 4);
  const outputName =
    input.outputFileName?.replace(/[\\/]+/g, "") ||
    `${basename(originalPath).replace(/\.[^.]+$/u, "")}-crop-4k.jpg`;
  const outputPath = join(dirname(originalPath), outputName);
  const cleanOriginalUrl = input.originalUrl.split(/[?#]/, 1)[0];
  const outputUrl = `${cleanOriginalUrl.slice(0, cleanOriginalUrl.lastIndexOf("/") + 1)}${outputName}`;

  const cropWidth = `floor(min(iw,ih*16/9)/${zoom}/2)*2`;
  const cropHeight = `floor(min(ih,iw*9/16)/${zoom}/2)*2`;
  const filter = [
    `crop=w='${cropWidth}':h='${cropHeight}':x='(iw-ow)*${x}':y='(ih-oh)*${y}'`,
    "scale=3840:2160:flags=lanczos",
    "setsar=1"
  ].join(",");

  const ffmpeg = await resolveFfmpegPath();
  const rendered = await runExec(ffmpeg, [
    "-y",
    "-i",
    originalPath,
    "-vf",
    filter,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    "-map_metadata",
    "-1",
    outputPath
  ]);

  if (!rendered.ok) {
    throw new Error(`4K crop rendering failed: ${rendered.stderr || "ffmpeg error"}`);
  }

  return {
    crop: { x, y, zoom },
    local4kUrl: `${outputUrl}?crop=${Date.now()}`
  };
}
