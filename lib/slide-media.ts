export const SUBTITLE_MODES = ["CUSTOM", "NONE", "FILENAME", "EXIF"] as const;
export type SubtitleMode = (typeof SUBTITLE_MODES)[number];
export const YOUTUBE_OFFLINE_TEXT = "YouTube-Video · nur online / online only";

type CaptionSlide = {
  type?: string;
  subtitleMode?: SubtitleMode | null;
  metadataTitle?: string | null;
  customSubtitle?: string | null;
  useFileNameSubtitle?: boolean;
  originalFileName?: string | null;
  asset?: { originalFilename?: string | null } | null;
};

export function shortenedFilename(value?: string | null) {
  return (value || "").split(/[/\\]/).pop()?.replace(/\.[^.]+$/, "").trim() || "";
}

export function getSubtitleMode(slide: CaptionSlide): SubtitleMode {
  if (slide.subtitleMode) return slide.subtitleMode;
  const custom = slide.customSubtitle?.trim();
  const filename = shortenedFilename(slide.originalFileName || slide.asset?.originalFilename);
  // Older imports stored the filename as a custom subtitle even for videos.
  if (custom && (slide.type !== "VIDEO" || custom !== filename)) return "CUSTOM";
  return slide.type !== "VIDEO" && slide.useFileNameSubtitle ? "FILENAME" : "NONE";
}

export function resolveSlideSubtitle(slide: CaptionSlide): string {
  switch (getSubtitleMode(slide)) {
    case "CUSTOM": return slide.customSubtitle?.trim() || "";
    case "FILENAME": return shortenedFilename(slide.originalFileName || slide.asset?.originalFilename);
    case "EXIF": return slide.metadataTitle?.trim() || "";
    case "NONE": return "";
  }
}

export function youtubeWatchUrl(videoId: string) {
  const url = new URL("https://www.youtube.com/watch");
  url.searchParams.set("v", videoId);
  return url;
}

export function parseYouTubeLink(value: string) {
  try {
    const url = new URL(value.trim());
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    const host = url.hostname.replace(/^(www\.|m\.)/, "");
    const [, kind, pathId] = url.pathname.split("/");
    let id: string | null | undefined;
    if (host === "youtu.be") id = kind;
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = kind === "watch" ? url.searchParams.get("v") : ["embed", "shorts", "live"].includes(kind) ? pathId : null;
    }
    if (!id || !/^[\w-]{11}$/.test(id)) return null;

    const watchUrl = youtubeWatchUrl(id);
    const captionPolicy = url.searchParams.get("cc_load_policy");
    if (captionPolicy === "0" || captionPolicy === "1") {
      watchUrl.searchParams.set("cc_load_policy", captionPolicy);
    }
    const language = url.searchParams.get("cc_lang_pref");
    if (language && /^[a-z]{2,8}(?:-[a-z0-9]{1,8}){0,7}$/i.test(language)) {
      watchUrl.searchParams.set("cc_lang_pref", language);
    }
    return { id, url: watchUrl.href };
  } catch {
    return null;
  }
}
