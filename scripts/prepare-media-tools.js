#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const platform = `${process.platform}-${process.arch}`;
const supported = new Set(["darwin-arm64", "win32-x64", "linux-x64"]);
if (!supported.has(platform)) {
  throw new Error(`Build on a supported native platform (macOS arm64, Windows x64, Linux x64). Got ${platform}.`);
}

const output = path.join(__dirname, "..", "resources", "media-tools");
const target = path.join(output, platform);
const suffix = process.platform === "win32" ? ".exe" : "";
const customTools = process.env.SLIDESHOW_MEDIA_TOOLS_DIR;

const binaries = ["ffmpeg", "ffprobe"].map((tool) => {
  const source = customTools
    ? path.resolve(customTools, tool + suffix)
    : require(`@${tool}-installer/${tool}`).path;
  if (!source || !fs.existsSync(source)) throw new Error(`Missing native ${tool} for ${platform}`);
  execFileSync(source, ["-version"], { stdio: "ignore" });
  return { tool, source };
});

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
for (const { tool, source } of binaries) {
  const destination = path.join(target, tool + suffix);
  fs.copyFileSync(source, destination);
  fs.chmodSync(destination, 0o755);
}
if (customTools) {
  for (const file of ["ffmpeg-sources.tar", "FFmpeg-COPYING.GPLv2", "x264-COPYING", "FreeType-LICENSE.TXT"]) {
    fs.copyFileSync(path.resolve(customTools, file), path.join(target, file));
  }
}

console.log(`[prepare-media-tools] Native ffmpeg and ffprobe ready for ${platform}`);
