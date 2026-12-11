import { execFile } from "child_process";
import { existsSync } from "fs";
import { join } from "path";

let cachedFfmpegPath: string | undefined;
let cachedFfprobePath: string | undefined;

function runVersionCheck(command: string) {
  return new Promise<boolean>((resolve) => {
    execFile(command, ["-version"], (error) => {
      resolve(!error);
    });
  });
}

function runtimeRequire(moduleName: string) {
  try {
    const loader = new Function("m", "return require(m);") as (m: string) => unknown;
    return loader(moduleName);
  } catch {
    return null;
  }
}

function installerBinaryPath(moduleName: string) {
  const loaded = runtimeRequire(moduleName) as unknown;
  if (!loaded) return null;
  if (typeof loaded === "string" && loaded) return loaded;
  if (typeof loaded === "object") {
    const candidate = loaded as { path?: string; default?: string };
    if (typeof candidate.path === "string" && candidate.path) return candidate.path;
    if (typeof candidate.default === "string" && candidate.default) return candidate.default;
  }
  return null;
}

function mediaToolsKey() {
  if (process.platform === "win32") return "win32-x64";
  return `${process.platform}-${process.arch}`;
}

function packagedMediaTool(name: "ffmpeg" | "ffprobe") {
  const resourcesPath = process.env.SLIDESHOW_RESOURCES_PATH;
  if (!resourcesPath) return null;
  const exe = process.platform === "win32" ? ".exe" : "";
  const candidate = join(resourcesPath, "media-tools", mediaToolsKey(), `${name}${exe}`);
  return existsSync(candidate) ? candidate : null;
}

export async function resolveFfmpegPath() {
  if (cachedFfmpegPath) return cachedFfmpegPath;

  if (process.env.FFMPEG_PATH && existsSync(process.env.FFMPEG_PATH)) {
    cachedFfmpegPath = process.env.FFMPEG_PATH;
    return cachedFfmpegPath;
  }

  const packaged = packagedMediaTool("ffmpeg");
  if (packaged) {
    cachedFfmpegPath = packaged;
    return cachedFfmpegPath;
  }

  if (await runVersionCheck("ffmpeg")) {
    cachedFfmpegPath = "ffmpeg";
    return cachedFfmpegPath;
  }

  const installerPath = installerBinaryPath("@ffmpeg-installer/ffmpeg");
  if (installerPath && existsSync(installerPath)) {
    cachedFfmpegPath = installerPath;
    return cachedFfmpegPath;
  }

  throw new Error("ffmpeg not found. Install ffmpeg or rebuild desktop media tools.");
}

export async function resolveFfprobePath() {
  if (cachedFfprobePath) return cachedFfprobePath;

  if (process.env.FFPROBE_PATH && existsSync(process.env.FFPROBE_PATH)) {
    cachedFfprobePath = process.env.FFPROBE_PATH;
    return cachedFfprobePath;
  }

  const packaged = packagedMediaTool("ffprobe");
  if (packaged) {
    cachedFfprobePath = packaged;
    return cachedFfprobePath;
  }

  if (await runVersionCheck("ffprobe")) {
    cachedFfprobePath = "ffprobe";
    return cachedFfprobePath;
  }

  const installerPath = installerBinaryPath("@ffprobe-installer/ffprobe");
  if (installerPath && existsSync(installerPath)) {
    cachedFfprobePath = installerPath;
    return cachedFfprobePath;
  }

  throw new Error("ffprobe not found. Install ffprobe or rebuild desktop media tools.");
}
