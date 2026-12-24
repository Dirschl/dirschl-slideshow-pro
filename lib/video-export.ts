import { resolveSlideSubtitle, YOUTUBE_OFFLINE_TEXT, type SubtitleMode } from "@/lib/slide-media";
import { execFile } from "child_process";
import { existsSync } from "fs";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { randomUUID } from "crypto";
import { basename, join } from "path";
import { tmpdir } from "os";
import { promisify } from "util";
import { desktopDownloadsDir, uniqueDownloadPath } from "@/lib/export-destination";
import { resolveFfmpegPath, resolveFfprobePath } from "@/lib/ffmpeg-tools";
import { renderCustomHtmlSlideToImage } from "@/lib/html-slide-render";
import { resolveSubtitleRenderStyle, subtitleStyleToFfmpeg } from "@/lib/subtitle-style";
import { getRuntimeStorageRoot, publicUrlToStoredPath } from "@/lib/runtime-storage";

type ExportSlide = {
  id: string;
  type: "IMAGE" | "VIDEO" | "TEXT" | "REDIRECT";
  originalFileName?: string | null;
  customSubtitle?: string | null;
  subtitleMode?: SubtitleMode | null;
  metadataTitle?: string | null;
  youtubeId?: string | null;
  posterUrl?: string | null;
  useFileNameSubtitle?: boolean;
  textContent?: string | null;
  textLayout?: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
  textHtml?: string | null;
  textCss?: string | null;
  durationMs: number | null;
  transitionMs?: number | null;
  asset: {
    originalFilename?: string;
    originalUrl: string;
    local4kUrl: string | null;
    webFhdUrl: string | null;
  } | null;
};

type ExportTrack = {
  asset: {
    originalUrl: string;
  };
};

type ExportShow = {
  id: string;
  slug: string;
  defaultSlideMs: number;
  transitionMs?: number;
  blendMode?: "HARD" | "SOFT";
  subtitlesEnabled?: boolean;
  subtitleBgColor?: string;
  subtitleCss?: string | null;
  slides: ExportSlide[];
  tracks: ExportTrack[];
};

type RenderedClip = {
  path: string;
  duration: number;
  subtitle: string;
  subtitleDuration: number;
  isVideo: boolean;
  audioSource?: string;
};

const probe = promisify(execFile);
const videoFilter = "fps=30,scale=3840:2160:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=3840:2160:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p";

function runExec(file: string, args: string[], cwd?: string) {
  return new Promise<{ ok: boolean; stderr: string }>((resolve) => {
    execFile(file, ["-nostdin", "-loglevel", "error", ...args], { cwd, windowsHide: true }, (error, _stdout, stderr) => {
      if (error) {
        resolve({ ok: false, stderr: String(stderr || error.message || "") });
        return;
      }
      resolve({ ok: true, stderr: String(stderr || "") });
    });
  });
}

function findVideoFont() {
  if (process.platform === "darwin") {
    return ["/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Helvetica.ttc"].find(existsSync);
  }
  if (process.platform === "win32") {
    const fonts = join(process.env.WINDIR || "C:\\Windows", "Fonts");
    return [join(fonts, "arial.ttf"), join(fonts, "segoeui.ttf")].find(existsSync);
  }
  return [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
  ].find(existsSync);
}

function publicUrlToLocalPath(url: string) {
  return publicUrlToStoredPath(url);
}

function bestImagePath(slide: ExportSlide) {
  if (!slide.asset) return null;
  const preferred = slide.asset.local4kUrl || slide.asset.webFhdUrl || slide.asset.originalUrl;
  const local = publicUrlToLocalPath(preferred);
  return local;
}

async function localVideoSource(slide: ExportSlide) {
  const ffprobe = await resolveFfprobePath();
  const asset = slide.asset;
  for (const url of new Set([asset?.local4kUrl, asset?.originalUrl, asset?.webFhdUrl])) {
    const path = url ? publicUrlToLocalPath(url) : null;
    if (!path || !existsSync(path)) continue;
    const { stdout } = await probe(ffprobe, [
      "-v", "error", "-protocol_whitelist", "file",
      "-show_entries", "format=format_name:stream=codec_type:stream_disposition=attached_pic", "-of", "json", path
    ]).catch(() => ({ stdout: "{}" }));
    const result = JSON.parse(stdout) as {
      format?: { format_name?: string };
      streams?: Array<{ codec_type?: string; disposition?: { attached_pic?: number } }>;
    };
    if (/^image2(?:pipe)?$|_pipe$/.test(result.format?.format_name || "")) continue;
    const streams = result.streams || [];
    if (streams.some((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic)) {
      return { path, hasAudio: streams.some((stream) => stream.codec_type === "audio") };
    }
  }
  throw new Error(`Lokale Videodatei fehlt oder ist nicht lesbar: ${resolveSlideSubtitle(slide) || asset?.originalFilename || slide.id}`);
}

function escapeDrawText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\[/g, "\\[")
    .replace(/]/g, "\\]")
    .replace(/\n/g, "\\n");
}

function withSubtitleFilter(
  base: string,
  subtitle: string,
  enabled: boolean,
  styleInput: ReturnType<typeof resolveSubtitleRenderStyle>,
  fontOption: string,
  displaySeconds?: number
) {
  if (!enabled || !subtitle || !styleInput || styleInput.hidden) return base;
  const safeSubtitle = escapeDrawText(subtitle);
  const ffStyle = subtitleStyleToFfmpeg(styleInput);
  const inset = (1 - ffStyle.widthFraction) / 2;
  const xExpr = ffStyle.textAlign === "left"
    ? `w*${inset}+${40 + ffStyle.paddingX}`
    : ffStyle.textAlign === "right" ? `w*${1 - inset}-text_w-${40 + ffStyle.paddingX}` : "(w-text_w)/2";
  const yExpr = ffStyle.top === undefined
    ? `h-${ffStyle.bottom + ffStyle.paddingY + Math.round(ffStyle.fontSize * 0.2)}-text_h`
    : String(ffStyle.top + ffStyle.paddingY);
  const boxHeight = Math.max(
    ffStyle.fontSize + ffStyle.paddingY * 2 + 20,
    Math.round(ffStyle.fontSize * 1.6 + ffStyle.paddingY * 2)
  );
  const boxYExpr = ffStyle.top === undefined ? `ih-${ffStyle.bottom + boxHeight}` : String(ffStyle.top);
  const enable = displaySeconds === undefined ? "" : `:enable='lt(t,${displaySeconds})'`;
  const drawBox = ffStyle.boxColor
    ? `,drawbox=x=iw*${inset}:y=${boxYExpr}:w=iw*${ffStyle.widthFraction}:h=${boxHeight}:color=${ffStyle.boxColor}:t=fill${enable}`
    : "";
  return `${base}${drawBox},drawtext=${fontOption}text='${safeSubtitle}':fontcolor=${ffStyle.fontColor}:fontsize=${ffStyle.fontSize}:x=${xExpr}:y=${yExpr}${enable}`;
}

function formatSrtTime(seconds: number) {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

async function muxSoundtrack(
  ffmpeg: string,
  videoPath: string,
  outputPath: string,
  tempDir: string,
  clips: RenderedClip[],
  overlaps: number[],
  musicPaths: string[]
) {
  const sections: Array<{ duration: number; isVideo: boolean; audioSource?: string }> = [];
  for (const [index, clip] of clips.entries()) {
    const duration = clip.duration - overlaps[index];
    const previous = sections.at(-1);
    if (!clip.isVideo && previous && !previous.isVideo) {
      previous.duration += duration;
    } else {
      sections.push({ duration, isVideo: clip.isVideo, audioSource: clip.audioSource });
    }
  }

  const stillSections = sections.filter((section) => !section.isVideo);
  const inputs = ["-i", videoPath];
  const filters: string[] = [];
  const format = "aformat=sample_rates=48000:channel_layouts=stereo";
  const hasMusic = stillSections.length > 0 && musicPaths.length > 0;
  if (hasMusic) {
    const audioPath = join(tempDir, "audio.m4a");
    const duration = stillSections.reduce((sum, section) => sum + section.duration, 0);
    const trackInputs = musicPaths.flatMap((path) => ["-protocol_whitelist", "file", "-i", path]);
    const tracks = musicPaths.map((_, index) => `[${index}:a:0]${format},asetpts=PTS-STARTPTS[track${index}]`);
    const labels = musicPaths.map((_, index) => `[track${index}]`).join("");
    const playlist = [...tracks, `${labels}concat=n=${musicPaths.length}:v=0:a=1[playlist]`].join(";");
    const step = await runExec(ffmpeg, [
      "-y", ...trackInputs, "-filter_complex", playlist, "-map", "[playlist]",
      "-t", String(duration), "-c:a", "aac", "-b:a", "256k", audioPath
    ]);
    if (!step.ok) throw new Error(`Audioexport fehlgeschlagen: ${step.stderr || "ffmpeg error"}`);
    inputs.push("-stream_loop", "-1", "-i", audioPath);
    if (stillSections.length > 1) {
      const labels = stillSections.map((_, index) => `[music${index}]`).join("");
      filters.push(`[1:a:0]asplit=${stillSections.length}${labels}`);
    }
  }

  const hasSound = hasMusic || sections.some((section) => section.audioSource);
  if (hasSound) {
    let inputIndex = hasMusic ? 2 : 1;
    let musicIndex = 0;
    let musicTime = 0;
    for (const [index, section] of sections.entries()) {
      let source = "anullsrc=r=48000:cl=stereo";
      if (section.audioSource) {
        inputs.push("-protocol_whitelist", "file", "-i", section.audioSource);
        source = `[${inputIndex++}:a:0]` + format;
      } else if (hasMusic && !section.isVideo) {
        const label = stillSections.length > 1 ? `[music${musicIndex++}]` : "[1:a:0]";
        source = `${label}atrim=start=${musicTime},asetpts=PTS-STARTPTS,${format}`;
        musicTime += section.duration;
      }
      filters.push(`${source},apad,atrim=duration=${section.duration},asetpts=PTS-STARTPTS[a${index}]`);
    }
    const audioSegments = sections.map((_, index) => `[a${index}]`).join("");
    filters.push(`${audioSegments}concat=n=${sections.length}:v=0:a=1[aout]`);
  }

  const result = await runExec(ffmpeg, [
    "-y", ...inputs,
    "-map", "0:v:0", "-c:v", "copy",
    ...(hasSound ? ["-filter_complex", filters.join(";"), "-map", "[aout]", "-c:a", "aac", "-b:a", "256k"] : []),
    "-movflags", "+faststart", outputPath
  ]);
  if (!result.ok) throw new Error(`Export speichern fehlgeschlagen: ${result.stderr || "ffmpeg error"}`);
}

export async function exportShowTo4kVideo(show: ExportShow) {
  const ffmpeg = await resolveFfmpegPath();
  const exportId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const downloadsDir = desktopDownloadsDir();
  const exportDir = downloadsDir
    ? await mkdtemp(join(tmpdir(), "slideshow-pro-video-"))
    : join(getRuntimeStorageRoot(), "exports", show.id, exportId);
  const tempDir = join(exportDir, "tmp");
  await mkdir(tempDir, { recursive: true });

  const videoPath = join(tempDir, "video.mp4");
  const defaultMs = Math.max(1000, Number(show.defaultSlideMs) || 5000);
  const subtitlesEnabled = show.subtitlesEnabled !== false;
  const subtitleStyle = resolveSubtitleRenderStyle({
    subtitleCss: show.subtitleCss || null,
    subtitleBgColor: show.subtitleBgColor
  });
  const burnInSubtitles = subtitlesEnabled && !subtitleStyle.hidden;
  const font = findVideoFont();
  // A relative filename keeps the FFmpeg filter independent of drive letters
  // and characters in the user's storage path.
  const fontOption = font ? "fontfile=video-font:" : "";
  if (font) await copyFile(font, join(tempDir, "video-font"));

  const clips: RenderedClip[] = [];

  let clipIndex = 0;
  for (const slide of show.slides) {
    if (slide.type === "REDIRECT") {
      continue;
    }

    const durationSeconds = Math.max(
      1,
      (Math.max(1000, Number(slide.durationMs ?? defaultMs)) || 1000) / 1000
    );
    const subtitle = resolveSlideSubtitle(slide);
    const clipPath = join(tempDir, `clip-${String(clipIndex).padStart(4, "0")}.mp4`);
    clipIndex += 1;
    const clip: RenderedClip = {
      path: clipPath, duration: durationSeconds, subtitle,
      subtitleDuration: durationSeconds, isVideo: slide.type === "VIDEO" && !slide.youtubeId
    };

    const posterPath = slide.youtubeId && slide.posterUrl ? publicUrlToStoredPath(slide.posterUrl) : null;
    const youtubePoster = posterPath && existsSync(posterPath) ? posterPath : null;
    if (slide.type === "IMAGE" || youtubePoster) {
      const imagePath = youtubePoster || bestImagePath(slide);
      if (!imagePath) continue;
      const filter = withSubtitleFilter(
        youtubePoster
          ? "fps=30,scale=3840:2160:force_original_aspect_ratio=increase,crop=3840:2160,setsar=1,format=yuv420p"
          : videoFilter,
        subtitle,
        burnInSubtitles,
        subtitleStyle,
        fontOption
      );

      const step = await runExec(ffmpeg, [
        "-y",
        "-loop",
        "1",
        "-t",
        String(durationSeconds),
        "-i",
        imagePath,
        "-vf",
        filter,
        "-r",
        "30",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-an",
        clipPath
      ], tempDir);
      if (!step.ok) {
        throw new Error(`Bild-Rendering fehlgeschlagen: ${step.stderr || "ffmpeg error"}`);
      }
    } else if (slide.type === "TEXT" || slide.youtubeId) {
      let textFilter = "";
      if (slide.textLayout === "CUSTOM" && (slide.textHtml || "").trim()) {
        const renderedPath = join(tempDir, `rendered-text-${slide.id}.png`);
        await renderCustomHtmlSlideToImage({
          html: slide.textHtml || "",
          css: slide.textCss || "",
          outputPath: renderedPath,
          width: 3840,
          height: 2160
        });
        textFilter = withSubtitleFilter(
          videoFilter,
          subtitle,
          burnInSubtitles,
          subtitleStyle,
          fontOption
        );

        const step = await runExec(ffmpeg, [
          "-y",
          "-loop",
          "1",
          "-t",
          String(durationSeconds),
          "-i",
          renderedPath,
          "-vf",
          textFilter,
          "-r",
          "30",
          "-c:v",
          "libx264",
          "-preset",
          "medium",
          "-crf",
          "20",
          "-pix_fmt",
          "yuv420p",
          "-an",
          clipPath
        ], tempDir);
        if (!step.ok) {
          throw new Error(`Custom-Text Rendering fehlgeschlagen: ${step.stderr || "ffmpeg error"}`);
        }
        clips.push(clip);
        continue;
      }

      const textValue = slide.youtubeId ? YOUTUBE_OFFLINE_TEXT : (slide.textContent || "Textslide").trim();
      const safeText = escapeDrawText(textValue);
      textFilter = withSubtitleFilter(
        `drawtext=${fontOption}text='${safeText}':fontcolor=white:fontsize=78:x=(w-text_w)/2:y=(h-text_h)/2`,
        subtitle,
        burnInSubtitles,
        subtitleStyle,
        fontOption
      );

      const step = await runExec(ffmpeg, [
        "-y",
        "-f",
        "lavfi",
        "-t",
        String(durationSeconds),
        "-i",
        "color=c=black:s=3840x2160:r=30",
        "-vf",
        textFilter,
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-an",
        clipPath
      ], tempDir);
      if (!step.ok) {
        throw new Error(`Text-Rendering fehlgeschlagen: ${step.stderr || "ffmpeg error"}`);
      }
    } else if (slide.type === "VIDEO") {
      const source = await localVideoSource(slide);
      const filter = withSubtitleFilter(
        `setpts=PTS-STARTPTS,${videoFilter}`,
        subtitle,
        burnInSubtitles,
        subtitleStyle,
        fontOption,
        durationSeconds
      );
      const step = await runExec(ffmpeg, [
        "-y",
        "-protocol_whitelist", "file",
        "-i", source.path,
        "-map", "0:V:0",
        "-vf",
        filter,
        "-r",
        "30",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-an",
        clipPath
      ], tempDir);
      if (!step.ok) {
        throw new Error(`Video-Slide Rendering fehlgeschlagen: ${step.stderr || "ffmpeg error"}`);
      }
      const { stdout } = await probe(await resolveFfprobePath(), [
        "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration",
        "-of", "csv=p=0", clipPath
      ]);
      clip.duration = Number(stdout.trim());
      if (!Number.isFinite(clip.duration) || clip.duration <= 0) {
        throw new Error(`Laufzeit der Videofolie konnte nicht ermittelt werden: ${subtitle || slide.id}`);
      }
      if (source.hasAudio) clip.audioSource = source.path;
    }

    clips.push(clip);
  }

  if (!clips.length) {
    throw new Error("Keine exportierbaren Slides vorhanden.");
  }

  const softTransitionSeconds = Math.max(0.1, (Math.max(100, Number(show.transitionMs) || 700)) / 1000);
  const overlaps = clips.map((clip, index) => {
    const next = clips[index + 1];
    if (show.blendMode !== "SOFT" || !next || clip.isVideo || next.isVideo) return 0;
    return Math.min(softTransitionSeconds, clip.duration / 2, next.duration / 2);
  });
  const totalSeconds = clips.reduce((sum, clip, index) => sum + clip.duration - overlaps[index], 0);

  if (overlaps.some((duration) => duration > 0)) {
    const inputArgs = clips.flatMap((clip) => ["-i", clip.path]);
    const filterParts = clips.map((_, i) => `[${i}:v]settb=1/30,setpts=PTS-STARTPTS[in${i}]`);
    let timeline = clips[0].duration;
    let previousLabel = "[in0]";

    for (let i = 1; i < clips.length; i += 1) {
      const outputLabel = i === clips.length - 1 ? "[vout]" : `[v${i}]`;
      const overlap = overlaps[i - 1];
      const inputs = `${previousLabel}[in${i}]`;
      const transition = overlap
        ? `xfade=transition=fade:duration=${overlap}:offset=${timeline - overlap}`
        : "concat=n=2:v=1:a=0,fps=30,settb=1/30";
      filterParts.push(`${inputs}${transition}${outputLabel}`);
      previousLabel = outputLabel;
      timeline += clips[i].duration - overlap;
    }

    const xfadeStep = await runExec(ffmpeg, [
      "-y",
      ...inputArgs,
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[vout]",
      "-t",
      String(totalSeconds),
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-an",
      videoPath
    ]);
    if (!xfadeStep.ok) {
      throw new Error(`Softe Überblendung fehlgeschlagen: ${xfadeStep.stderr || "ffmpeg error"}`);
    }
  } else {
    const listPath = join(tempDir, "clips.txt");
    const list = clips.map(({ path }) => `file '${path.replace(/'/g, "'\\''")}'`).join("\n");
    await writeFile(listPath, list, "utf8");

    const concatStep = await runExec(ffmpeg, [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-c",
      "copy",
      videoPath
    ]);
    if (!concatStep.ok) {
      throw new Error(`Clip-Verkettung fehlgeschlagen: ${concatStep.stderr || "ffmpeg error"}`);
    }
  }

  const outputName = `${show.slug}-youtube-4k.mp4`;
  const outputPath = downloadsDir
    ? await uniqueDownloadPath(downloadsDir, outputName)
    : join(exportDir, outputName);
  const subtitleName = `${show.slug}-youtube-4k.srt`;
  const subtitlePath = downloadsDir
    ? await uniqueDownloadPath(downloadsDir, subtitleName)
    : join(exportDir, subtitleName);

  const musicPaths = show.tracks
    .map((track) => publicUrlToLocalPath(track.asset.originalUrl))
    .filter((value): value is string => Boolean(value));
  await muxSoundtrack(ffmpeg, videoPath, outputPath, tempDir, clips, overlaps, musicPaths);

  let subtitleFileWritten = false;
  if (subtitlesEnabled) {
    const srtLines: string[] = [];
    let cursor = 0;
    let cueIndex = 1;

    for (const [index, clip] of clips.entries()) {
      const subtitle = clip.subtitle.trim();
      const start = cursor;
      cursor += clip.duration - overlaps[index];
      if (!subtitle) continue;
      srtLines.push(String(cueIndex));
      srtLines.push(`${formatSrtTime(start)} --> ${formatSrtTime(Math.min(cursor, start + clip.subtitleDuration))}`);
      srtLines.push(subtitle);
      srtLines.push("");
      cueIndex += 1;
    }

    if (srtLines.length) {
      await writeFile(subtitlePath, srtLines.join("\n"), "utf8");
      subtitleFileWritten = true;
    }
  }

  await rm(tempDir, { recursive: true, force: true });
  if (downloadsDir) {
    await rm(exportDir, { recursive: true, force: true });
  }

  return {
    url: downloadsDir ? null : `/exports/${show.id}/${exportId}/${basename(outputPath)}`,
    savedPath: downloadsDir ? outputPath : null,
    fileName: basename(outputPath),
    durationSeconds: totalSeconds,
    subtitleUrl: subtitleFileWritten && !downloadsDir ? `/exports/${show.id}/${exportId}/${subtitleName}` : null,
    subtitleSavedPath: subtitleFileWritten && downloadsDir ? subtitlePath : null,
    subtitleFileName: subtitleFileWritten ? basename(subtitlePath) : null
  };
}
