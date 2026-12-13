import { execFile } from "child_process";
import { randomUUID } from "crypto";
import { mkdir, rm, stat, writeFile } from "fs/promises";
import { join } from "path";
import { promisify } from "util";
import { resolveFfmpegPath } from "@/lib/ffmpeg-tools";
import { getStoredPath } from "@/lib/runtime-storage";

const run = promisify(execFile);
const MAX_POSTER_BYTES = 12 * 1024 * 1024;

export async function makeVideoPoster(
  showId: string,
  input: { videoPath: string; seconds?: number } | { image: File } | { youtubeId: string }
): Promise<string | null> {
  const name = `${randomUUID()}-poster-fhd.jpg`;
  const dir = getStoredPath("uploads", [showId, "posters"]);
  if (!dir) return null;
  await mkdir(dir, { recursive: true });
  const output = join(dir, name);
  const temporary = `${output}.input`;
  let complete = false;

  try {
    let source: string;
    if ("youtubeId" in input) {
      if (!/^[\w-]{11}$/.test(input.youtubeId)) return null;
      const signal = AbortSignal.timeout(6000);
      let bytes: Buffer | null = null;
      for (const name of ["maxresdefault", "mqdefault", "hqdefault"]) {
        const response = await fetch(`https://i.ytimg.com/vi/${input.youtubeId}/${name}.jpg`, {
          redirect: "error", signal
        });
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/jpeg")) continue;
        const image = Buffer.from(await response.arrayBuffer());
        if (image.length > 0 && image.length <= MAX_POSTER_BYTES) {
          bytes = image;
          break;
        }
      }
      if (!bytes) return null;
      await writeFile(temporary, bytes);
      source = temporary;
    } else if ("image" in input) {
      if (!input.image.size || input.image.size > MAX_POSTER_BYTES) return null;
      await writeFile(temporary, Buffer.from(await input.image.arrayBuffer()));
      source = temporary;
    } else {
      source = input.videoPath;
    }

    const seconds = "videoPath" in input ? input.seconds : undefined;
    await run(await resolveFfmpegPath(), [
      "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file",
      ...(seconds === undefined ? [] : ["-ss", String(seconds)]),
      "-i", source, "-map", "0:V:0", "-an", "-frames:v", "1",
      "-vf", "youtubeId" in input
        ? "crop='min(iw,trunc(ih*16/9/2)*2)':'min(ih,trunc(iw*9/16/2)*2)',scale='min(1280,iw)':-2:flags=lanczos,setsar=1"
        : "scale='min(960,iw)':-2:flags=lanczos,setsar=1",
      "-q:v", "4", "-map_metadata", "-1", "-update", "1", output
    ], { timeout: 20000, windowsHide: true });
    complete = (await stat(output)).size > 0;
    return complete ? `/uploads/${showId}/posters/${name}` : null;
  } catch {
    return null;
  } finally {
    await rm(temporary, { force: true });
    if (!complete) await rm(output, { force: true });
  }
}
