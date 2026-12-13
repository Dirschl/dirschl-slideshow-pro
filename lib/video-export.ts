import { resolveSlideSubtitle, YOUTUBE_OFFLINE_TEXT, type SubtitleMode } from "@/lib/slide-media";
import { execFile } from "child_process";
import { existsSync } from "fs";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { randomUUID } from "crypto";
import { basename, join } from "path";
import { tmpdir } from "os";
import { desktopDownloadsDir, uniqueDownloadPath } from "@/lib/export-destination";
import { resolveFfmpegPath } from "@/lib/ffmpeg-tools";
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

function runExec(file: string, args: string[], cwd?: string) {
  return new Promise<{ ok: boolean; stderr: string }>((resolve) => {
    execFile(file, args, { cwd }, (error, _stdout, stderr) => {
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

function bestVideoPath(slide: ExportSlide) {
  if (!slide.asset) return null;
  const preferred = slide.asset.local4kUrl || slide.asset.webFhdUrl || slide.asset.originalUrl;
  return publicUrlToLocalPath(preferred);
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
  fontOption: string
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
  const drawBox = ffStyle.boxColor
    ? `,drawbox=x=iw*${inset}:y=${boxYExpr}:w=iw*${ffStyle.widthFraction}:h=${boxHeight}:color=${ffStyle.boxColor}:t=fill`
    : "";
  return `${base}${drawBox},drawtext=${fontOption}text='${safeSubtitle}':fontcolor=${ffStyle.fontColor}:fontsize=${ffStyle.fontSize}:x=${xExpr}:y=${yExpr}`;
}

function formatSrtTime(seconds: number) {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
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

  const clips: string[] = [];
  const clipDurations: number[] = [];
  const clipSubtitles: string[] = [];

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

    const posterPath = slide.youtubeId && slide.posterUrl ? publicUrlToStoredPath(slide.posterUrl) : null;
    const youtubePoster = posterPath && existsSync(posterPath) ? posterPath : null;
    if (slide.type === "IMAGE" || youtubePoster) {
      const imagePath = youtubePoster || bestImagePath(slide);
      if (!imagePath) continue;
      const sizing = youtubePoster
        ? "scale=3840:2160:force_original_aspect_ratio=increase,crop=3840:2160"
        : "scale=3840:2160:force_original_aspect_ratio=decrease,pad=3840:2160:(ow-iw)/2:(oh-ih)/2";
      const filter = withSubtitleFilter(
        `fps=30,${sizing},format=yuv420p`,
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
          "fps=30,scale=3840:2160:force_original_aspect_ratio=decrease,pad=3840:2160:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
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
        clips.push(clipPath);
        clipDurations.push(durationSeconds);
        clipSubtitles.push(subtitle);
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
      const videoSource = bestVideoPath(slide);
      if (!videoSource) continue;
      const filter = withSubtitleFilter(
        "fps=30,scale=3840:2160:force_original_aspect_ratio=decrease,pad=3840:2160:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
        subtitle,
        burnInSubtitles,
        subtitleStyle,
        fontOption
      );
      const step = await runExec(ffmpeg, [
        "-y",
        "-i",
        videoSource,
        "-t",
        String(durationSeconds),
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
    }

    clips.push(clipPath);
    clipDurations.push(durationSeconds);
    clipSubtitles.push(subtitle);
  }

  if (!clips.length) {
    throw new Error("Keine exportierbaren Slides vorhanden.");
  }

  const softTransitionSeconds = Math.max(0.1, (Math.max(100, Number(show.transitionMs) || 700)) / 1000);
  const useSoftTransitions = show.blendMode === "SOFT" && clips.length > 1;
  let totalSeconds = clipDurations.reduce((sum, value) => sum + value, 0);

  if (useSoftTransitions) {
    const inputArgs = clips.flatMap((clip) => ["-i", clip]);
    const filterParts: string[] = [];
    let offset = Math.max(0, clipDurations[0] - softTransitionSeconds);
    let previousLabel = "[0:v]";

    for (let i = 1; i < clips.length; i += 1) {
      const outputLabel = i === clips.length - 1 ? "[vout]" : `[v${i}]`;
      filterParts.push(`${previousLabel}[${i}:v]xfade=transition=fade:duration=${softTransitionSeconds}:offset=${offset}${outputLabel}`);
      previousLabel = outputLabel;
      if (i < clips.length - 1) {
        offset += Math.max(0, clipDurations[i] - softTransitionSeconds);
      }
    }

    totalSeconds = Math.max(1, totalSeconds - softTransitionSeconds * (clips.length - 1));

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
    const list = clips.map((clip) => `file '${clip.replace(/'/g, "'\\''")}'`).join("\n");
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

  const audioPaths = show.tracks
    .map((track) => publicUrlToLocalPath(track.asset.originalUrl))
    .filter((value): value is string => Boolean(value));

  if (!audioPaths.length) {
    const muxStep = await runExec(ffmpeg, [
      "-y",
      "-i",
      videoPath,
      "-c:v",
      "copy",
      "-an",
      outputPath
    ]);
    if (!muxStep.ok) {
      throw new Error(`Export speichern fehlgeschlagen: ${muxStep.stderr || "ffmpeg error"}`);
    }
  } else {
    const audioListPath = join(tempDir, "audio.txt");
    const audioList = audioPaths.map((path) => `file '${path.replace(/'/g, "'\\''")}'`).join("\n");
    await writeFile(audioListPath, audioList, "utf8");

    const audioPath = join(tempDir, "audio.m4a");
    const audioStep = await runExec(ffmpeg, [
      "-y",
      "-stream_loop",
      "-1",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      audioListPath,
      "-t",
      String(totalSeconds),
      "-c:a",
      "aac",
      "-b:a",
      "256k",
      audioPath
    ]);
    if (!audioStep.ok) {
      throw new Error(`Audioexport fehlgeschlagen: ${audioStep.stderr || "ffmpeg error"}`);
    }

    const muxStep = await runExec(ffmpeg, [
      "-y",
      "-i",
      videoPath,
      "-i",
      audioPath,
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-shortest",
      "-movflags",
      "+faststart",
      outputPath
    ]);
    if (!muxStep.ok) {
      throw new Error(`Video/Audiomix fehlgeschlagen: ${muxStep.stderr || "ffmpeg error"}`);
    }
  }

  let subtitleFileWritten = false;
  if (subtitlesEnabled) {
    const srtLines: string[] = [];
    const transitionSeconds = Math.max(0.1, (Math.max(100, Number(show.transitionMs) || 700)) / 1000);
    const overlap = useSoftTransitions ? transitionSeconds : 0;
    let cursor = 0;
    let cueIndex = 1;

    for (let i = 0; i < clipDurations.length; i += 1) {
      const subtitle = (clipSubtitles[i] || "").trim();
      const start = cursor;
      const next = cursor + clipDurations[i] - (i < clipDurations.length - 1 ? overlap : 0);
      cursor = next;
      if (!subtitle) continue;
      srtLines.push(String(cueIndex));
      srtLines.push(`${formatSrtTime(start)} --> ${formatSrtTime(Math.max(start + 0.2, next))}`);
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
