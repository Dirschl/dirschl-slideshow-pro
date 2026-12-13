"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { WatermarkPositionPreview } from "@/components/slideshow/watermark-position-preview";
import { ImageCropDialog } from "@/components/slideshow/image-crop-dialog";
import { VideoPosterDialog } from "@/components/slideshow/video-poster-dialog";
import { getSubtitleMode, parseYouTubeLink, resolveSlideSubtitle, youtubeWatchUrl, type SubtitleMode } from "@/lib/slide-media";
import { TextSlideEditor } from "@/components/slideshow/text-slide-editor";
import { resolveSubtitleRenderStyle, SUBTITLE_PRESETS, subtitleStyleToReactStyle } from "@/lib/subtitle-style";
import {
  findMatchingBuiltInPreset,
  getSubtitleDraftCss,
  startSubtitleDraft,
  subtitleDraftKey,
  type SavedSubtitlePreset,
  type SubtitleDraft
} from "@/lib/subtitle-drafts";
import { fetchSubtitleLibrary } from "@/lib/subtitle-preset-client";
import { OFFLINE_CONSENT_HEADER, securePublishTarget, staticPublishRestriction } from "@/lib/publish-safety";
import { APP_TITLE } from "@/lib/app-version";
import {
  DEFAULT_BRAND_HTML_DE,
  DEFAULT_BRAND_HTML_EN,
  DEFAULT_BRAND_LINK_URL,
  DEFAULT_BRAND_LOGO_URL,
  defaultBrandHtml
} from "@/lib/brand-defaults";
import { LocaleProvider } from "@/components/locale-provider";
import {
  DEFAULT_LOCALE,
  detectPreferredLocale,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  t,
  type AppLocale
} from "@/lib/i18n";
import { ensureTextBlocks, type TextBlock } from "@/lib/text-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ShowListItem = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  seoIndex: boolean;
  updatedAt: string;
  _count: {
    slides: number;
    tracks: number;
  };
};

type ShowDetail = {
  id: string;
  publishRevision: string;
  slug: string;
  title: string;
  description: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImageUrl: string | null;
  seoIndex: boolean;
  publicEnabled?: boolean;
  accessMode?: "public" | "token" | "token_email";
  accessToken?: string | null;
  downloadsEnabled?: boolean;
  downloadEmailVerification?: boolean;
  shareEnabled?: boolean;
  audioEnabled?: boolean;
  subtitlesEnabled?: boolean;
  brandLogoUrl?: string | null;
  brandHtml?: string | null;
  brandLinkUrl?: string | null;
  defaultSlideMs: number;
  transitionMs: number;
  blendMode?: "HARD" | "SOFT";
  loopEnabled: boolean;
  subtitleBgColor: string;
  subtitleCss?: string | null;
  blurEdges?: boolean;
  watermarkUrl?: string | null;
  watermarkX?: number | null;
  watermarkY?: number | null;
  watermarkScale?: number | null;
  watermarkOpacity?: number | null;
  keyboardEnabled: boolean;
  mutedByDefault: boolean;
  slides: Array<{
    id: string;
    type: "IMAGE" | "VIDEO" | "TEXT" | "REDIRECT";
    originalFileName: string | null;
    customSubtitle: string | null;
    useFileNameSubtitle: boolean;
    subtitleMode?: SubtitleMode | null;
    metadataTitle?: string | null;
    youtubeId?: string | null;
    youtubeUrl?: string | null;
    posterUrl?: string | null;
    textContent: string | null;
    textLayout?: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
    textHtml?: string | null;
    textCss?: string | null;
    textBlocks?: TextBlock[] | null;
    redirectUrl: string | null;
    durationMs: number | null;
    transitionMs: number | null;
    cropX?: number;
    cropY?: number;
    cropZoom?: number;
    cropApplied?: boolean;
    asset: {
      originalUrl: string;
      local4kUrl: string | null;
      webFhdUrl: string | null;
      thumb240Url?: string | null;
      originalFilename: string;
    } | null;
  }>;
  tracks: Array<{
    id: string;
    title: string | null;
    artist?: string | null;
    asset: {
      originalUrl: string;
      local4kUrl: string | null;
      webFhdUrl: string | null;
      coverUrl?: string | null;
      coverThumbUrl?: string | null;
      originalFilename: string;
    };
  }>;
};

type ShareData = {
  title: string;
  description: string | null;
  publicUrl: string;
  embedUrl: string;
  heroUrl: string;
  appEmbedUrl?: string;
  ogImageUrl: string | null;
  wordpressShortcode: string;
  iframe: string;
  heroIframe: string;
};

type SessionUser = {
  id: string;
  name: string | null;
  email: string | null;
};

type TextTemplate = {
  id: string;
  name: string;
  html: string;
  css: string | null;
};

type VideoExportResult = {
  url: string | null;
  savedPath?: string | null;
  fileName: string;
  durationSeconds: number;
  subtitleUrl?: string | null;
  subtitleSavedPath?: string | null;
  subtitleFileName?: string | null;
};

type WebExportProgress = {
  message: string;
  percent: number;
  current?: number;
  total?: number;
};

type WebExportEvent =
  | { type: "progress"; progress: WebExportProgress }
  | { type: "error"; message: string }
  | { type: "done"; export: WebExportResult };

type WebExportResult = {
  url: string | null;
  previewUrl: string | null;
  savedPath?: string | null;
  fileName: string;
  folderName: string;
  folderUrlExample?: string;
  shortcode: string;
  slideCount: number;
  trackCount: number;
};

type PublishTargetSettings = {
  siteUrl: string;
  apiKey: string;
  showPublicBaseUrl?: string;
};

type WebPublishResult = {
  folderUrl: string;
  shortcode: string;
  mode?: "show-host" | "wordpress-zip";
  export: WebExportResult | Pick<WebExportResult, "slideCount" | "trackCount">;
  uploadedFiles?: number;
  skippedFiles?: number;
  deletedFiles?: number;
  uploadBytes?: number;
};

type PublishedRevision = { folderUrl: string; revision: string };

type WebPublishProgress = {
  stage: "export" | "compare" | "upload" | "originals" | "finalize" | "show_ready" | "done";
  message: string;
  current?: number;
  total?: number;
  percent: number;
  uploadedFiles?: number;
  skippedFiles?: number;
  deletedFiles?: number;
  uploadBytes?: number;
  folderUrl?: string;
  shortcode?: string;
  originalsPending?: number;
  originalsDone?: number;
};

type AccessLogItem = {
  id: string;
  email: string | null;
  event_type: string;
  detail: string | null;
  created_at: string;
};

type ShowDefaults = {
  seoIndex: boolean;
  downloadsEnabled: boolean;
  subtitlesEnabled: boolean;
  autosortMode: "NAME" | "DATE";
};

const SHOW_DEFAULTS_STORAGE_KEY = "slideshow-pro:show-defaults";
const PUBLISH_SETTINGS_STORAGE_KEY = "slideshow-pro:publish-settings";
const PUBLISHED_URLS_STORAGE_KEY = "slideshow-pro:published-urls";
const PUBLISHED_REVISIONS_STORAGE_KEY = "slideshow-pro:published-revisions";
export default function HomePage() {
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [locale, setLocale] = useState<AppLocale>(DEFAULT_LOCALE);
  const [localeReady, setLocaleReady] = useState(false);

  const [shows, setShows] = useState<ShowListItem[]>([]);
  const [activeShowId, setActiveShowId] = useState<string | null>(null);
  const selectedShowId = useRef<string | null>(null);
  const [activeShow, setActiveShow] = useState<ShowDetail | null>(null);
  const [shareData, setShareData] = useState<ShareData | null>(null);

  const [newTitle, setNewTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [playbackMs, setPlaybackMs] = useState(5000);
  const [blendMode, setBlendMode] = useState<"HARD" | "SOFT">("HARD");
  const [subtitleDraft, setSubtitleDraft] = useState<SubtitleDraft | null>(null);
  const [subtitleLibrary, setSubtitleLibrary] = useState<SavedSubtitlePreset[]>([]);
  const [subtitlePresetName, setSubtitlePresetName] = useState("");
  const [subtitleStorageMessage, setSubtitleStorageMessage] = useState<string | null>(null);
  const [subtitlePresetBusy, setSubtitlePresetBusy] = useState(false);
  const subtitlePresetBusyRef = useRef(false);
  const subtitleCss = subtitleDraft?.showId === activeShow?.id && subtitleDraft
    ? getSubtitleDraftCss(subtitleDraft, subtitleLibrary)
    : activeShow?.subtitleCss ?? "";
  const subtitlePreviewStyle = resolveSubtitleRenderStyle({ subtitleCss });
  const ownSubtitlePresets = subtitleLibrary.filter((preset) => !findMatchingBuiltInPreset(preset));

  const [uploadMessage, setUploadMessage] = useState<string | null>(null);

  const [textSlideContent, setTextSlideContent] = useState("");
  const [textSlideLayout, setTextSlideLayout] = useState<"CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM">("CENTER");
  const [textSlideHtml, setTextSlideHtml] = useState("");
  const [textSlideCss, setTextSlideCss] = useState("");
  const [redirectSlideUrl, setRedirectSlideUrl] = useState("");
  const [templates, setTemplates] = useState<TextTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [templateMessage, setTemplateMessage] = useState<string | null>(null);

  const [accessLogs, setAccessLogs] = useState<AccessLogItem[]>([]);
  const [wpAnalytics, setWpAnalytics] = useState<{
    counts: Record<string, number>;
    events: Array<{ event_type: string; email?: string | null; detail?: string | null; created_at: string }>;
  } | null>(null);
  const [wpAnalyticsMessage, setWpAnalyticsMessage] = useState<string | null>(null);
  const [wpAnalyticsBusy, setWpAnalyticsBusy] = useState(false);

  const [dragSlideId, setDragSlideId] = useState<string | null>(null);
  const [dropSlideId, setDropSlideId] = useState<string | null>(null);
  const [dropSlideSide, setDropSlideSide] = useState<"before" | "after" | null>(null);
  const [selectedSlideIds, setSelectedSlideIds] = useState<string[]>([]);
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [letterboxBySlideId, setLetterboxBySlideId] = useState<Record<string, boolean>>({});
  const [dragTrackId, setDragTrackId] = useState<string | null>(null);
  const [dropTrackId, setDropTrackId] = useState<string | null>(null);
  const [editingTextSlideId, setEditingTextSlideId] = useState<string | null>(null);
  const [brandHtmlDraft, setBrandHtmlDraft] = useState("");
  const [brandLinkDraft, setBrandLinkDraft] = useState("");
  const [brandLogoFile, setBrandLogoFile] = useState<File | null>(null);
  const [editingRedirectSlideId, setEditingRedirectSlideId] = useState<string | null>(null);
  const [editingRedirectUrl, setEditingRedirectUrl] = useState("");
  const [editingRedirectMessage, setEditingRedirectMessage] = useState<string | null>(null);
  const [editingSlideTitleId, setEditingSlideTitleId] = useState<string | null>(null);
  const [editingSlideTitleValue, setEditingSlideTitleValue] = useState("");
  const [bulkCaptionValue, setBulkCaptionValue] = useState("");
  const [bulkSlidesBusy, setBulkSlidesBusy] = useState(false);
  const [cropSlide, setCropSlide] = useState<ShowDetail["slides"][number] | null>(null);
  const [showCreateOpen, setShowCreateOpen] = useState(false);
  const [defaultsDialogOpen, setDefaultsDialogOpen] = useState(false);
  const [showSettingsOpen, setShowSettingsOpen] = useState(false);
  const [showEditTitle, setShowEditTitle] = useState("");
  const [showEditSlug, setShowEditSlug] = useState("");
  const [showSettingsMessage, setShowSettingsMessage] = useState<string | null>(null);
  const [settingsAccessMode, setSettingsAccessMode] = useState<"public" | "token" | "token_email">("token");
  const [settingsSeoIndex, setSettingsSeoIndex] = useState(false);
  const [settingsDownloadsEnabled, setSettingsDownloadsEnabled] = useState(false);
  const [settingsShareEnabled, setSettingsShareEnabled] = useState(false);
  const [settingsAudioEnabled, setSettingsAudioEnabled] = useState(false);
  const [settingsSubtitlesEnabled, setSettingsSubtitlesEnabled] = useState(true);
  const [settingsMutedByDefault, setSettingsMutedByDefault] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    "general" | "player" | "access" | "brand" | "analytics" | "publish"
  >("general");
  const [settingsBlurEdges, setSettingsBlurEdges] = useState(false);
  const [accessTokenDraft, setAccessTokenDraft] = useState("");
  const [accessTokenSaving, setAccessTokenSaving] = useState(false);
  const [settingsDescription, setSettingsDescription] = useState("");
  const [settingsSeoTitle, setSettingsSeoTitle] = useState("");
  const [settingsSeoDescription, setSettingsSeoDescription] = useState("");
  const [settingsOgSlideId, setSettingsOgSlideId] = useState("");
  const [settingsWatermarkX, setSettingsWatermarkX] = useState(0.85);
  const [settingsWatermarkY, setSettingsWatermarkY] = useState(0.85);
  const [settingsWatermarkScale, setSettingsWatermarkScale] = useState(0.18);
  const [settingsWatermarkOpacity, setSettingsWatermarkOpacity] = useState(1);
  const [watermarkPreview, setWatermarkPreview] = useState<string | null>(null);
  const [watermarkFile, setWatermarkFile] = useState<File | null>(null);
  const [settingsClearWatermark, setSettingsClearWatermark] = useState(false);
  const [settingsClearBrandLogo, setSettingsClearBrandLogo] = useState(false);
  const [settingsBaseline, setSettingsBaseline] = useState<string | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const settingsSavingRef = useRef(false);
  const [settingsOffset, setSettingsOffset] = useState({ x: 0, y: 0 });
  const settingsDialogRef = useRef<HTMLDivElement>(null);
  const settingsDrag = useRef<{
    id: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [settingsCloseConfirmOpen, setSettingsCloseConfirmOpen] = useState(false);
  const [videoExportBusy, setVideoExportBusy] = useState(false);
  const [videoExportResult, setVideoExportResult] = useState<VideoExportResult | null>(null);
  const [webExportBusy, setWebExportBusy] = useState(false);
  const [webExportProgress, setWebExportProgress] = useState<WebExportProgress | null>(null);
  const [webExportResult, setWebExportResult] = useState<WebExportResult | null>(null);
  const [webPublishBusy, setWebPublishBusy] = useState(false);
  const [webPublishProgress, setWebPublishProgress] = useState<WebPublishProgress | null>(null);
  const [webPublishResult, setWebPublishResult] = useState<WebPublishResult | null>(null);
  const [publishSiteUrl, setPublishSiteUrl] = useState("");
  const [publishApiKey, setPublishApiKey] = useState("");
  const [showPublicBaseUrl, setShowPublicBaseUrl] = useState("");
  const [publishedFolderByShowId, setPublishedFolderByShowId] = useState<Record<string, string>>({});
  const [publishedRevisions, setPublishedRevisions] = useState<Record<string, PublishedRevision>>({});
  const webPublishBusyRef = useRef(false);
  const backgroundPublishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playerFrame = useRef<HTMLIFrameElement>(null);
  const pendingPlayerFocus = useRef<{ showId: string; expectedFocus: Element } | null>(null);
  const previewStartSlideId = useRef<string | null>(null);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [playerFullscreen, setPlayerFullscreen] = useState(false);
  const [showSearch, setShowSearch] = useState("");
  const [posterSlide, setPosterSlide] = useState<ShowDetail["slides"][number] | null>(null);
  const attemptedPosters = useRef(new Set<string>());
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [editingYouTubeSlideId, setEditingYouTubeSlideId] = useState<string | null>(null);
  const [youtubeError, setYoutubeError] = useState("");
  const [youtubeBusy, setYoutubeBusy] = useState(false);
  const [sharePanelOpen, setSharePanelOpen] = useState(false);
  const [mediaTab, setMediaTab] = useState<"slides" | "audio">("slides");
  const [slideCreatorMode, setSlideCreatorMode] = useState<"TEXT" | "REDIRECT" | "YOUTUBE" | null>(null);
  const [slideFileDropActive, setSlideFileDropActive] = useState(false);
  const [trackFileDropActive, setTrackFileDropActive] = useState(false);
  const [slideFileDropTarget, setSlideFileDropTarget] = useState<{ slideId: string; side: "before" | "after" } | null>(null);
  const [trackFileDropTarget, setTrackFileDropTarget] = useState<{ trackId: string; side: "before" | "after" } | null>(null);
  const [slideInsertMenuTarget, setSlideInsertMenuTarget] = useState<{ slideId: string; side: "before" | "after" } | null>(null);
  const slideInsertMenuButton = useRef<HTMLButtonElement | null>(null);
  const [pendingMediaInsertTarget, setPendingMediaInsertTarget] = useState<{ slideId: string; side: "before" | "after" } | null>(null);
  const [slideCreateTarget, setSlideCreateTarget] = useState<{ slideId: string; side: "before" | "after" } | null>(null);
  const [locationOrigin, setLocationOrigin] = useState("");
  const [showDefaults, setShowDefaults] = useState<ShowDefaults>({
    seoIndex: true,
    downloadsEnabled: false,
    subtitlesEnabled: true,
    autosortMode: "NAME"
  });
  const mediaPickerRef = useRef<HTMLInputElement | null>(null);
  const mediaFolderPickerRef = useRef<HTMLInputElement | null>(null);

  function formatMediaLabel(raw: string | null | undefined) {
    const value = (raw || "").normalize("NFC").trim();
    if (!value) return "";
    return value.replace(/\.[^./\\]+$/u, "").trim();
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setUploadMessage(t(locale, "copied"));
    } catch {
      setUploadMessage(t(locale, "copyFailed"));
    }
  }

  async function loadSession() {
    try {
      const response = await fetch("/api/auth/session");
      if (!response.ok) {
        setSessionUser(null);
        return;
      }

      const data = (await response.json()) as { user: SessionUser };
      setSessionUser(data.user);
    } catch {
      setSessionUser(null);
    } finally {
      setSessionLoading(false);
    }
  }

  function changeActiveShow(showId: string | null) {
    selectedShowId.current = showId;
    if (pendingPlayerFocus.current?.showId !== showId) pendingPlayerFocus.current = null;
    setActiveShowId(showId);
  }

  async function loadShows({ focusInitialShow = false } = {}) {
    const response = await fetch("/api/slideshows");
    if (!response.ok) return;

    const data = (await response.json()) as { shows: ShowListItem[] };
    setShows(data.shows);

    if (!data.shows.some((item) => item.id === selectedShowId.current)) {
      const firstShowId = data.shows[0]?.id ?? null;
      if (focusInitialShow && firstShowId) {
        pendingPlayerFocus.current = { showId: firstShowId, expectedFocus: document.body };
      }
      changeActiveShow(firstShowId);
    }
  }

  async function loadTemplates() {
    const response = await fetch("/api/text-templates");
    if (!response.ok) {
      setTemplates([]);
      return;
    }

    const data = (await response.json()) as { templates: TextTemplate[] };
    setTemplates(data.templates);
  }

  async function loadShow(showId: string): Promise<ShowDetail | null> {
    const response = await fetch(`/api/slideshows/${encodeURIComponent(showId)}`, {
      cache: "no-store"
    });
    if (!response.ok) return null;

    const data = (await response.json()) as { show: ShowDetail };
    if (selectedShowId.current !== showId) return null;
    setActiveShow(data.show);
    setPreviewRevision((current) => current + 1);
    setSelectedSlideIds((current) =>
      current.filter((id) => data.show.slides.some((slide) => slide.id === id))
    );
    const shareResponse = await fetch(`/api/public/slideshows/${encodeURIComponent(data.show.slug)}/share`);
    const sharePayload = shareResponse.ok ? (await shareResponse.json()) as { share: ShareData } : null;
    if (selectedShowId.current === showId) setShareData(sharePayload?.share ?? null);
    return data.show;
  }

  async function loadAccessLogs(showId: string) {
    const response = await fetch(`/api/slideshows/${encodeURIComponent(showId)}/access-logs`);
    if (!response.ok) {
      setAccessLogs([]);
      return [];
    }
    const data = (await response.json()) as { logs: AccessLogItem[] };
    setAccessLogs(data.logs);
    return data.logs;
  }

  async function downloadAccessLogs(showId: string, slug: string) {
    const logs = await loadAccessLogs(showId);
    const lines = [
      `Slideshow: ${slug}`,
      `Exportiert: ${new Date().toISOString()}`,
      "",
      ...logs.map((entry) =>
        [
          new Date(entry.created_at).toISOString(),
          entry.event_type,
          entry.email || "-",
          entry.detail || "-"
        ].join(" | ")
      )
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `access-log-${slug}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(href);
  }

  async function loadWpAnalytics(slug: string) {
    setWpAnalyticsBusy(true);
    setWpAnalyticsMessage(null);
    try {
      const site = publishSiteUrl.trim();
      const key = publishApiKey.trim();
      if (!site || !key) {
        setWpAnalytics(null);
        setWpAnalyticsMessage(t(locale, "publishNeedCredentials"));
        return;
      }
      const url = `${securePublishTarget(site)}/wp-json/slideshow-pro/v1/analytics?slug=${encodeURIComponent(slug)}&limit=50`;
      const response = await fetch(url, {
        redirect: "error",
        headers: { "X-Slideshow-Pro-Key": key }
      });
      if (response.status === 404) {
        setWpAnalytics(null);
        setWpAnalyticsMessage(t(locale, "analyticsUnavailable"));
        return;
      }
      if (!response.ok) {
        setWpAnalytics(null);
        setWpAnalyticsMessage((await response.text()) || t(locale, "analyticsUnavailable"));
        return;
      }
      const data = (await response.json()) as {
        counts?: Record<string, number>;
        events?: Array<{ event_type: string; email?: string | null; detail?: string | null; created_at: string }>;
      };
      setWpAnalytics({
        counts: data.counts || {},
        events: data.events || []
      });
      if (!(data.events || []).length) {
        setWpAnalyticsMessage(t(locale, "analyticsEmpty"));
      }
    } catch {
      setWpAnalytics(null);
      setWpAnalyticsMessage(t(locale, "analyticsUnavailable"));
    } finally {
      setWpAnalyticsBusy(false);
    }
  }

  async function clearAccessLogs(showId: string) {
    const confirmed = window.confirm(t(locale, "accessLogClearConfirm"));
    if (!confirmed) return;

    const response = await fetch(`/api/slideshows/${encodeURIComponent(showId)}/access-logs`, {
      method: "DELETE"
    });
    if (!response.ok) return;

    setAccessLogs([]);
  }

  async function exportShowVideo4k(showId: string) {
    setVideoExportBusy(true);
    setVideoExportResult(null);
    setUploadMessage(null);

    const response = await fetch(`/api/slideshows/${encodeURIComponent(showId)}/export/video`, {
      method: "POST"
    });

    setVideoExportBusy(false);

    if (!response.ok) {
      setUploadMessage(await response.text());
      return;
    }

    const payload = (await response.json()) as { export: VideoExportResult };
    setVideoExportResult(payload.export);
    setUploadMessage(payload.export.savedPath ? t(locale, "videoSaved", { path: payload.export.savedPath }) : t(locale, "videoExportDone"));
  }

  useEffect(() => {
    if (!watermarkFile) {
      setWatermarkPreview(null);
      return;
    }
    const url = URL.createObjectURL(watermarkFile);
    setWatermarkPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [watermarkFile]);

  async function exportShowWebsite(showId: string, width?: 1920 | 3840) {
    const isPrivate = activeShow && resolveShowAccessMode(activeShow) !== "public";
    const needsConsent = Boolean(width && (isPrivate || (showSettingsOpen && settingsAccessMode !== "public")));
    if (needsConsent && !window.confirm(t(locale, "offlinePrivateConfirm"))) return;

    setWebExportBusy(true);
    setWebExportResult(null);
    setWebExportProgress(width ? { message: t(locale, "exportZipBusy"), percent: 0 } : null);
    setShowSettingsMessage(null);

    try {
      if (showSettingsOpen && isShowSettingsDirty() && !(await saveAllShowSettings())) return;
      const query = width ? "?width=" + width : "";
      const response = await fetch("/api/slideshows/" + encodeURIComponent(showId) + "/export/web" + query, {
        method: "POST",
        headers: width ? {
          Accept: "application/x-ndjson",
          ...(needsConsent ? { [OFFLINE_CONSENT_HEADER]: "yes" } : {})
        } : undefined
      });

      if (!response.ok) {
        setShowSettingsMessage(await response.text());
        return;
      }

      let result: WebExportResult;
      if (width && response.headers.get("content-type")?.includes("application/x-ndjson")) {
        const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
        if (!reader) throw new Error(t(locale, "offlineExportInterrupted"));
        let buffer = "";
        let completed: WebExportResult | undefined;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const lines = (buffer + value).split("\n");
            buffer = lines.pop() || "";
            for (const line of lines) {
              if (!line) continue;
              const event = JSON.parse(line) as WebExportEvent;
              if (event.type === "progress") setWebExportProgress(event.progress);
              if (event.type === "error") throw new Error(event.message);
              if (event.type === "done") completed = event.export;
            }
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
        if (!completed) throw new Error(t(locale, "offlineExportInterrupted"));
        result = completed;
      } else {
        const payload = (await response.json()) as { export: WebExportResult };
        result = payload.export;
      }
      if (width) setWebExportProgress({ message: t(locale, "offlineExportDone"), percent: 100 });
      setWebExportResult(result);
      setShowSettingsMessage(result.savedPath ? t(locale, "websiteZipSaved", { path: result.savedPath }) : t(locale, "websiteFolderReady"));
    } catch (error) {
      setShowSettingsMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setWebExportBusy(false);
      setWebExportProgress((progress) => progress?.percent === 100 ? progress : null);
    }
  }

  function rememberPublishedRevision(showId: string, revision: PublishedRevision | null) {
    setPublishedRevisions((current) => {
      const next = { ...current };
      if (revision) next[showId] = revision;
      else delete next[showId];
      window.localStorage.setItem(PUBLISHED_REVISIONS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  async function publishShowWebsite(showId: string, options?: { background?: boolean }) {
    const credentials = { siteUrl: publishSiteUrl.trim(), apiKey: publishApiKey.trim(), showPublicBaseUrl: showPublicBaseUrl.trim() };
    if (!credentials.apiKey || !credentials.siteUrl) {
      if (!options?.background) setShowSettingsMessage(t(locale, "publishNeedCredentials"));
      return;
    }
    if (webPublishBusyRef.current) return;

    webPublishBusyRef.current = true;
    setWebPublishBusy(true);
    if (!options?.background) setWebPublishResult(null);
    setWebPublishProgress({
      stage: "export",
      message: options?.background ? t(locale, "publishBackground") : t(locale, "publishStarting"),
      percent: 1
    });
    if (!options?.background) setShowSettingsMessage(null);

    try {
      const response = await fetch(`/api/slideshows/${encodeURIComponent(showId)}/publish/web`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials)
      });

      if (!response.ok) {
        if (!options?.background) setShowSettingsMessage(await response.text());
        return;
      }

      if (!response.body) {
        if (!options?.background) setShowSettingsMessage("Keine Fortschrittsdaten vom Server.");
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let sawDone = false;
      let sawError = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let separator = buffer.indexOf("\n\n");
        while (separator >= 0) {
          const chunk = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          separator = buffer.indexOf("\n\n");

          const lines = chunk.split("\n");
          let eventName = "message";
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }
          if (!dataLines.length) continue;

          let payload: unknown = null;
          try {
            payload = JSON.parse(dataLines.join("\n"));
          } catch {
            continue;
          }

          if (eventName === "progress") {
            setWebPublishProgress(payload as WebPublishProgress);
            continue;
          }

          if (eventName === "show_ready") {
            const ready = payload as {
              folderUrl?: string;
              shortcode?: string;
              originalsPending?: number;
            };
            if (ready.folderUrl) {
              setPublishedFolderByShowId((current) => {
                const next = { ...current, [showId]: ready.folderUrl! };
                if (typeof window !== "undefined") {
                  window.localStorage.setItem(PUBLISHED_URLS_STORAGE_KEY, JSON.stringify(next));
                }
                return next;
              });
              setWebPublishResult((current) => ({
                folderUrl: ready.folderUrl!,
                shortcode: ready.shortcode || current?.shortcode || "",
                export: current?.export || {
                  url: null,
                  previewUrl: null,
                  savedPath: null,
                  fileName: "",
                  folderName: "",
                  shortcode: ready.shortcode || "",
                  folderUrlExample: ready.folderUrl!,
                  slideCount: 0,
                  trackCount: 0
                },
                uploadedFiles: current?.uploadedFiles,
                skippedFiles: current?.skippedFiles,
                deletedFiles: current?.deletedFiles,
                uploadBytes: current?.uploadBytes
              }));
              if (!options?.background || (ready.originalsPending && ready.originalsPending > 0)) {
                setShowSettingsMessage(
                  ready.originalsPending && ready.originalsPending > 0
                    ? t(locale, "publishShowReady")
                    : t(locale, "publishedSummary", {
                        url: ready.folderUrl,
                        uploaded: 0,
                        skipped: 0
                      })
                );
              }
            }
            continue;
          }

          if (eventName === "error") {
            sawError = true;
            const message =
              payload && typeof payload === "object" && "message" in payload
                ? String((payload as { message: unknown }).message)
                : t(locale, "publishFailed");
            if (!options?.background) setShowSettingsMessage(message);
            continue;
          }

          if (eventName === "done") {
            sawDone = true;
            const donePayload = payload as { publish?: WebPublishResult; publishRevision?: string };
            if (donePayload.publish) {
              setWebPublishResult(donePayload.publish);
              const publishedExport = donePayload.publish.export;
              setWebExportResult("fileName" in publishedExport ? publishedExport : null);
              const { folderUrl } = donePayload.publish;
              if (folderUrl) {
                setPublishedFolderByShowId((current) => {
                  const next = { ...current, [showId]: folderUrl };
                  if (typeof window !== "undefined") {
                    window.localStorage.setItem(PUBLISHED_URLS_STORAGE_KEY, JSON.stringify(next));
                  }
                  return next;
                });
                if (typeof donePayload.publishRevision === "string") {
                  rememberPublishedRevision(showId, { folderUrl, revision: donePayload.publishRevision });
                }
              }
              const uploaded = donePayload.publish.uploadedFiles ?? 0;
              const skipped = donePayload.publish.skippedFiles ?? 0;
              setShowSettingsMessage(
                t(locale, "publishedSummary", {
                  url: donePayload.publish.folderUrl,
                  uploaded,
                  skipped
                })
              );
            }
          }
        }
      }

      if (!sawDone && !sawError && !options?.background) {
        setShowSettingsMessage(t(locale, "publishDoneNoMessage"));
      }
    } catch (error) {
      if (!options?.background) {
        setShowSettingsMessage(error instanceof Error ? error.message : t(locale, "publishFailed"));
      }
    } finally {
      webPublishBusyRef.current = false;
      setWebPublishBusy(false);
    }
  }

  async function publishCurrentShow() {
    if (!activeShow) return;
    const restriction = currentPublishRestriction();
    if (restriction === "verifiedOriginals" || (restriction === "privateShow" && !showPublicBaseUrl.trim())) {
      const message = t(locale, restriction === "privateShow" ? "publishManagedHostRequired" : "publishVerifiedBlocked");
      if (showSettingsOpen) setShowSettingsMessage(message);
      else setUploadMessage(message);
      return;
    }
    if (showSettingsOpen && isShowSettingsDirty() && !(await saveAllShowSettings())) return;
    await publishShowWebsite(activeShow.id);
  }

  async function changeOnlineAccess(show: ShowDetail, revoke = false) {
    if (webPublishBusyRef.current) return;
    if (!publishSiteUrl.trim() || !publishApiKey.trim() || !showPublicBaseUrl.trim()) {
      setShowSettingsMessage(t(locale, "publishManagedHostRequired"));
      return;
    }
    const savedLink = publishedFolderByShowId[show.id];
    if (savedLink) {
      try {
        const expected = securePublishTarget(showPublicBaseUrl) + "/" + encodeURIComponent(show.slug) + "/";
        if (new URL(savedLink).href !== expected) {
          setShowSettingsMessage(t(locale, "publishVisibilityWrongTarget"));
          return;
        }
      } catch {
        setShowSettingsMessage(t(locale, "publishVisibilityWrongTarget"));
        return;
      }
    }
    if (revoke && !window.confirm(t(locale, "publishPrivateRevokeConfirm"))) return;
    if (!revoke && isShowSettingsDirty() && !(await saveAllShowSettings())) return;

    webPublishBusyRef.current = true;
    setWebPublishBusy(true);
    setWebPublishProgress(null);
    setShowSettingsMessage(null);
    try {
      const response = await fetch(`/api/slideshows/${encodeURIComponent(show.id)}/publish/web`, {
        method: revoke ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteUrl: publishSiteUrl, apiKey: publishApiKey, showPublicBaseUrl })
      });
      if (!response.ok) throw new Error(await response.text());
      const { url } = await response.json() as { url: string };
      setPublishedFolderByShowId((current) => {
        const next = { ...current };
        if (revoke) delete next[show.id];
        else next[show.id] = url;
        window.localStorage.setItem(PUBLISHED_URLS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
      if (revoke) {
        rememberPublishedRevision(show.id, null);
        setWebPublishResult((current) => current?.folderUrl === url ? null : current);
      }
      setShowSettingsMessage(t(locale, revoke ? "publishPrivateRevoked" : "publishVisibilityDone"));
    } catch (error) {
      setShowSettingsMessage(error instanceof Error ? error.message : String(error));
    } finally {
      webPublishBusyRef.current = false;
      setWebPublishBusy(false);
    }
  }

  function scheduleBackgroundPublish(showId: string) {
    if (activeShow?.id === showId && staticPublishRestriction(activeShow)) return;
    if (!publishSiteUrl.trim() || !publishApiKey.trim()) return;
    if (!publishedFolderByShowId[showId]) return;
    if (backgroundPublishTimerRef.current) clearTimeout(backgroundPublishTimerRef.current);
    backgroundPublishTimerRef.current = setTimeout(() => {
      backgroundPublishTimerRef.current = null;
      void publishShowWebsite(showId, { background: true });
    }, 6000);
  }

  function savePublishSettings() {
    if (typeof window === "undefined") return;
    const next: PublishTargetSettings = {
      siteUrl: publishSiteUrl.trim(),
      apiKey: publishApiKey.trim(),
      showPublicBaseUrl: showPublicBaseUrl.trim()
    };
    window.localStorage.setItem(PUBLISH_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  }

  function resolveShowAccessMode(show: ShowDetail): "public" | "token" | "token_email" {
    if (show.accessMode === "public" || show.accessMode === "token" || show.accessMode === "token_email") {
      return show.accessMode;
    }
    return show.publicEnabled ? "public" : "token_email";
  }

  function currentPublishRestriction() {
    if (!activeShow) return null;
    if (!showSettingsOpen) return staticPublishRestriction(activeShow);
    return staticPublishRestriction({
      ...activeShow,
      accessMode: settingsAccessMode,
      downloadsEnabled: settingsDownloadsEnabled,
      downloadEmailVerification: settingsAccessMode === resolveShowAccessMode(activeShow)
        ? activeShow.downloadEmailVerification
        : false
    });
  }

  function buildSettingsSnapshot(show: ShowDetail) {
    return JSON.stringify({
      title: showEditTitle.trim(),
      slug: showEditSlug.trim(),
      playbackMs: Math.max(1000, Number(playbackMs) || 5000),
      blendMode,
      subtitleCss: subtitleCss.trim(),
      brandHtml: brandHtmlDraft,
      brandLink: brandLinkDraft.trim(),
      brandLogoFile: Boolean(brandLogoFile),
      clearBrandLogo: settingsClearBrandLogo,
      accessMode: settingsAccessMode,
      accessToken: settingsAccessMode === "public" ? "" : accessTokenDraft.trim(),
      seoIndex: settingsAccessMode === "public" ? settingsSeoIndex : false,
      downloadsEnabled: settingsDownloadsEnabled,
      shareEnabled: settingsShareEnabled,
      audioEnabled: settingsAudioEnabled,
      subtitlesEnabled: settingsSubtitlesEnabled,
      mutedByDefault: settingsMutedByDefault,
      blurEdges: settingsBlurEdges,
      description: settingsDescription.trim(),
      seoTitle: settingsSeoTitle.trim(),
      seoDescription: settingsSeoDescription.trim(),
      ogSlideId: settingsOgSlideId,
      watermarkX: settingsWatermarkX,
      watermarkY: settingsWatermarkY,
      watermarkScale: settingsWatermarkScale,
      watermarkOpacity: settingsWatermarkOpacity,
      watermarkFile: Boolean(watermarkFile),
      clearWatermark: settingsClearWatermark,
      publishSiteUrl: publishSiteUrl.trim(),
      publishApiKey: publishApiKey.trim(),
      showPublicBaseUrl: showPublicBaseUrl.trim()
    });
  }

  function captureSettingsBaseline(show: ShowDetail) {
    const mode = resolveShowAccessMode(show);
    const brandHtml = show.brandHtml || defaultBrandHtml(locale);
    const brandLink = (show.brandLinkUrl || DEFAULT_BRAND_LINK_URL).trim();
    setShowEditTitle(show.title);
    setShowEditSlug(show.slug);
    setPlaybackMs(show.defaultSlideMs || 5000);
    setBlendMode(show.blendMode === "SOFT" ? "SOFT" : "HARD");
    setBrandHtmlDraft(brandHtml);
    setBrandLinkDraft(brandLink);
    setBrandLogoFile(null);
    setSettingsClearBrandLogo(false);
    setSettingsAccessMode(mode);
    setSettingsSeoIndex(Boolean(show.seoIndex) && mode === "public");
    setSettingsDownloadsEnabled(Boolean(show.downloadsEnabled));
    setSettingsShareEnabled(Boolean(show.shareEnabled));
    setSettingsAudioEnabled(Boolean(show.audioEnabled));
    setSettingsSubtitlesEnabled(show.subtitlesEnabled ?? true);
    setSettingsMutedByDefault(Boolean(show.mutedByDefault));
    setSettingsBlurEdges(Boolean(show.blurEdges));
    setAccessTokenDraft(show.accessToken || "");
    setSettingsDescription(show.description || "");
    setSettingsSeoTitle(show.seoTitle || show.title || "");
    setSettingsSeoDescription(show.seoDescription || show.description || "");
    setSettingsOgSlideId("");
    setSettingsWatermarkX(Number(show.watermarkX ?? 0.85));
    setSettingsWatermarkY(Number(show.watermarkY ?? 0.85));
    setSettingsWatermarkScale(Number(show.watermarkScale ?? 0.18));
    setSettingsWatermarkOpacity(Number(show.watermarkOpacity ?? 1));
    setWatermarkFile(null);
    setSettingsClearWatermark(false);
    setShowSettingsMessage(null);
    setSettingsCloseConfirmOpen(false);
    setSettingsBaseline(
      JSON.stringify({
        title: show.title.trim(),
        slug: show.slug.trim(),
        playbackMs: show.defaultSlideMs || 5000,
        blendMode: show.blendMode === "SOFT" ? "SOFT" : "HARD",
        subtitleCss: (show.subtitleCss ?? "").trim(),
        brandHtml,
        brandLink,
        brandLogoFile: false,
        clearBrandLogo: false,
        accessMode: mode,
        accessToken: mode === "public" ? "" : (show.accessToken || "").trim(),
        seoIndex: Boolean(show.seoIndex) && mode === "public",
        downloadsEnabled: Boolean(show.downloadsEnabled),
        shareEnabled: Boolean(show.shareEnabled),
        audioEnabled: Boolean(show.audioEnabled),
        subtitlesEnabled: show.subtitlesEnabled ?? true,
        mutedByDefault: Boolean(show.mutedByDefault),
        blurEdges: Boolean(show.blurEdges),
        description: (show.description || "").trim(),
        seoTitle: (show.seoTitle || show.title || "").trim(),
        seoDescription: (show.seoDescription || show.description || "").trim(),
        ogSlideId: "",
        watermarkX: Number(show.watermarkX ?? 0.85),
        watermarkY: Number(show.watermarkY ?? 0.85),
        watermarkScale: Number(show.watermarkScale ?? 0.18),
        watermarkOpacity: Number(show.watermarkOpacity ?? 1),
        watermarkFile: false,
        clearWatermark: false,
        publishSiteUrl: publishSiteUrl.trim(),
        publishApiKey: publishApiKey.trim(),
        showPublicBaseUrl: showPublicBaseUrl.trim()
      })
    );
  }

  function isShowSettingsDirty() {
    if (!activeShow || !settingsBaseline) return false;
    return buildSettingsSnapshot(activeShow) !== settingsBaseline;
  }

  function persistSubtitleDraft(draft: SubtitleDraft) {
    setSubtitleDraft(draft);
    if (!sessionUser) return false;
    try {
      localStorage.setItem(subtitleDraftKey(sessionUser.id, draft.showId), JSON.stringify(draft));
      setSubtitleStorageMessage(null);
      return true;
    } catch {
      setSubtitleStorageMessage(t(locale, "subtitleStorageFailed"));
      return false;
    }
  }

  async function saveNamedSubtitlePreset() {
    const name = subtitlePresetName.trim();
    if (!subtitleDraft || !name || subtitlePresetBusyRef.current) return null;
    if (!subtitleCss.trim()) {
      setSubtitleStorageMessage(t(locale, "subtitlePresetNeedsCss"));
      return null;
    }

    subtitlePresetBusyRef.current = true;
    setSubtitlePresetBusy(true);
    setSubtitleStorageMessage(null);
    try {
      const response = await fetch("/api/subtitle-presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, css: subtitleCss })
      });
      if (response.status === 409) {
        setSubtitleStorageMessage(t(locale, "subtitlePresetDuplicate"));
        return null;
      }
      if (!response.ok) throw new Error();

      const { preset } = await response.json() as { preset: SavedSubtitlePreset };
      const builtIn = findMatchingBuiltInPreset(preset);
      setSubtitleLibrary((current) => [...current, preset].sort((a, b) => a.name.localeCompare(b.name)));
      setSubtitlePresetName("");
      const next = {
        ...subtitleDraft,
        selection: builtIn?.id ?? preset.id,
        versions: { ...subtitleDraft.versions, [subtitleDraft.selection]: subtitleCss }
      };
      if (persistSubtitleDraft(next)) setSubtitleStorageMessage(t(locale, "subtitlePresetSaved"));
      return next;
    } catch {
      setSubtitleStorageMessage(t(locale, "subtitlePresetSaveFailed"));
      return null;
    } finally {
      subtitlePresetBusyRef.current = false;
      setSubtitlePresetBusy(false);
    }
  }

  async function deleteSelectedSubtitlePreset() {
    if (!subtitleDraft || subtitlePresetBusyRef.current) return;
    const preset = subtitleLibrary.find(({ id }) => id === subtitleDraft.selection);
    if (!preset || !window.confirm(t(locale, "subtitleDeleteConfirm", { name: preset.name }))) return;

    subtitlePresetBusyRef.current = true;
    setSubtitlePresetBusy(true);
    try {
      const response = await fetch("/api/subtitle-presets/" + encodeURIComponent(preset.id), { method: "DELETE" });
      if (!response.ok) throw new Error();
      const versions = { ...subtitleDraft.versions };
      delete versions[preset.id];
      setSubtitleLibrary((current) => current.filter(({ id }) => id !== preset.id));
      setSubtitlePresetName("");
      if (persistSubtitleDraft({
        ...subtitleDraft,
        selection: "custom",
        versions: { ...versions, custom: versions.custom ?? subtitleCss }
      })) setSubtitleStorageMessage(t(locale, "subtitlePresetDeleted"));
    } catch {
      setSubtitleStorageMessage(t(locale, "subtitlePresetDeleteFailed"));
    } finally {
      subtitlePresetBusyRef.current = false;
      setSubtitlePresetBusy(false);
    }
  }

  function startDraggingSettings(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || event.button !== 0 ||
        (event.target instanceof Element && event.target.closest("button"))) return;
    const rect = settingsDialogRef.current?.getBoundingClientRect();
    if (!rect) return;
    settingsDrag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      ...settingsOffset,
      minX: settingsOffset.x + 8 - rect.left,
      maxX: settingsOffset.x + window.innerWidth - rect.right - 8,
      minY: settingsOffset.y + 8 - rect.top,
      maxY: settingsOffset.y + window.innerHeight - rect.bottom - 8
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveSettingsDialog(event: PointerEvent<HTMLDivElement>) {
    const drag = settingsDrag.current;
    if (drag?.id !== event.pointerId) return;
    setSettingsOffset({
      x: Math.min(drag.maxX, Math.max(drag.minX, drag.x + event.clientX - drag.startX)),
      y: Math.min(drag.maxY, Math.max(drag.minY, drag.y + event.clientY - drag.startY))
    });
  }

  async function openShowSettings(showId: string) {
    changeActiveShow(showId);
    const loaded = await loadShow(showId);
    if (!loaded) return;
    let library: SavedSubtitlePreset[] = [];
    let recovered: SubtitleDraft | null = null;
    setSubtitleStorageMessage(null);
    if (sessionUser) {
      try {
        recovered = JSON.parse(localStorage.getItem(subtitleDraftKey(sessionUser.id, showId)) || "null");
      } catch {
        setSubtitleStorageMessage(t(locale, "subtitleStorageFailed"));
      }
      try {
        const { presets, aliases } = await fetchSubtitleLibrary(sessionUser.id);
        library = presets;
        if (recovered && Object.hasOwn(aliases, recovered.selection)) {
          const oldId = recovered.selection;
          const newId = aliases[oldId];
          recovered = {
            ...recovered,
            selection: newId,
            versions: Object.hasOwn(recovered.versions, oldId)
              ? { ...recovered.versions, [newId]: recovered.versions[oldId] }
              : recovered.versions
          };
        }
      } catch {
        setSubtitleStorageMessage(t(locale, "subtitleLibraryFailed"));
      }
    }
    setSubtitleLibrary(library);
    setSubtitleDraft(startSubtitleDraft(showId, (loaded.subtitleCss ?? "").trim(), library, recovered));
    setSubtitlePresetName("");
    setSettingsOffset({ x: 0, y: 0 });
    setSettingsTab("general");
    captureSettingsBaseline(loaded);
    setShowSettingsOpen(true);
  }

  async function saveAllShowSettings(draftToSave = subtitleDraft) {
    if (!activeShow || settingsSavingRef.current) return false;
    settingsSavingRef.current = true;
    setSettingsSaving(true);
    setShowSettingsMessage(null);
    try {
      const patchResponse = await fetch(`/api/slideshows/${activeShow.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: showEditTitle.trim() || activeShow.title,
          slug: showEditSlug.trim() || activeShow.slug,
          defaultSlideMs: Math.max(1000, Number(playbackMs) || 5000),
          blendMode,
          subtitleCss: subtitleCss.trim() || null,
          accessMode: settingsAccessMode,
          seoIndex: settingsAccessMode === "public" ? settingsSeoIndex : false,
          downloadsEnabled: settingsDownloadsEnabled,
          ...(settingsAccessMode === "token_email" || settingsAccessMode !== resolveShowAccessMode(activeShow)
            ? { downloadEmailVerification: false }
            : {}),
          shareEnabled: settingsShareEnabled,
          audioEnabled: settingsAudioEnabled,
          subtitlesEnabled: settingsSubtitlesEnabled,
          mutedByDefault: settingsMutedByDefault,
          blurEdges: settingsBlurEdges,
          description: settingsDescription.trim() || null,
          seoTitle: settingsSeoTitle.trim() || null,
          seoDescription: settingsSeoDescription.trim() || null,
          watermarkX: settingsWatermarkX,
          watermarkY: settingsWatermarkY,
          watermarkScale: settingsWatermarkScale,
          watermarkOpacity: settingsWatermarkOpacity,
          ...(settingsAccessMode === "token" || settingsAccessMode === "token_email"
            ? { accessToken: accessTokenDraft.trim() || null }
            : {})
        })
      });
      if (!patchResponse.ok) {
        setShowSettingsMessage(await patchResponse.text());
        return false;
      }

      const formData = new FormData();
      formData.set("brandHtml", brandHtmlDraft);
      formData.set("brandLinkUrl", brandLinkDraft.trim());
      if (settingsClearBrandLogo) formData.set("clearLogo", "1");
      if (brandLogoFile) formData.set("logo", brandLogoFile);
      const brandResponse = await fetch(`/api/slideshows/${encodeURIComponent(activeShow.id)}/brand`, {
        method: "POST",
        body: formData
      });
      if (!brandResponse.ok) {
        setShowSettingsMessage((await brandResponse.text()) || t(locale, "brandSaveFailed"));
        return false;
      }

      if (settingsClearWatermark || watermarkFile) {
        const watermarkData = new FormData();
        watermarkData.set("x", String(settingsWatermarkX));
        watermarkData.set("y", String(settingsWatermarkY));
        watermarkData.set("scale", String(settingsWatermarkScale));
        if (settingsClearWatermark) watermarkData.set("clear", "1");
        if (watermarkFile) watermarkData.set("file", watermarkFile);
        const watermarkResponse = await fetch(
          `/api/slideshows/${encodeURIComponent(activeShow.id)}/watermark`,
          { method: "POST", body: watermarkData }
        );
        if (!watermarkResponse.ok) {
          setShowSettingsMessage((await watermarkResponse.text()) || "Watermark save failed");
          return false;
        }
      }

      if (settingsOgSlideId) {
        const ogResponse = await fetch(
          `/api/slideshows/${encodeURIComponent(activeShow.id)}/og-image`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ slideId: settingsOgSlideId })
          }
        );
        if (!ogResponse.ok) {
          setShowSettingsMessage((await ogResponse.text()) || "og:image failed");
          return false;
        }
      }

      savePublishSettings();
      setBrandLogoFile(null);
      setSettingsClearBrandLogo(false);
      const loaded = await loadShow(activeShow.id);
      await loadShows();
      if (draftToSave?.showId === activeShow.id) {
        persistSubtitleDraft({ ...draftToSave, savedCss: subtitleCss.trim() });
      }
      if (loaded) captureSettingsBaseline(loaded);
      setShowSettingsMessage(t(locale, "showSaved"));
      return true;
    } catch (error) {
      setShowSettingsMessage(error instanceof Error ? error.message : t(locale, "brandSaveFailed"));
      return false;
    } finally {
      settingsSavingRef.current = false;
      setSettingsSaving(false);
    }
  }

  function forceCloseShowSettings() {
    setSettingsCloseConfirmOpen(false);
    setShowSettingsOpen(false);
    setSettingsBaseline(null);
  }

  function requestCloseShowSettings() {
    if (settingsSavingRef.current || subtitlePresetBusyRef.current) return;
    if (!isShowSettingsDirty() && !subtitlePresetName.trim()) {
      forceCloseShowSettings();
      return;
    }
    setSettingsCloseConfirmOpen(true);
  }

  async function confirmSaveAndCloseShowSettings() {
    if (settingsSavingRef.current || subtitlePresetBusyRef.current) return;
    const wantsNamedPreset = Boolean(subtitlePresetName.trim());
    const nextDraft = wantsNamedPreset ? await saveNamedSubtitlePreset() : subtitleDraft;
    if (wantsNamedPreset && !nextDraft) {
      setSettingsCloseConfirmOpen(false);
      return;
    }
    const saved = !isShowSettingsDirty() || await saveAllShowSettings(nextDraft);
    if (!saved) {
      setSettingsCloseConfirmOpen(false);
      return;
    }
    forceCloseShowSettings();
  }

  function focusPlayerForSelectedShow(showId: string, frame: HTMLIFrameElement) {
    const request = pendingPlayerFocus.current;
    if (request?.showId !== showId || selectedShowId.current !== showId) return;
    const preview = frame.contentDocument;
    if (preview?.URL !== frame.src || preview.readyState !== "complete") return;
    const player = preview.getElementById("sp-root");
    if (!player) return;

    pendingPlayerFocus.current = null;
    if (document.activeElement === request.expectedFocus) player.focus({ preventScroll: true });
  }

  function selectShowFromList(showId: string, trigger: HTMLButtonElement) {
    trigger.focus({ preventScroll: true });
    pendingPlayerFocus.current = { showId, expectedFocus: trigger };
    changeActiveShow(showId);
    if (activeShow?.id === showId && playerFrame.current) {
      focusPlayerForSelectedShow(showId, playerFrame.current);
    }
  }

  function focusEditorPreview(slideId: string, focus = true) {
    previewStartSlideId.current = slideId;
    const frame = playerFrame.current;
    if (focus) frame?.focus({ preventScroll: true });
    frame?.contentWindow?.postMessage({ type: "slideshow-pro-editor-slide", id: slideId, focus }, "*");
  }

  async function createShow(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);

    const response = await fetch("/api/slideshows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle || "Neue Slideshow" })
    });

    setSaving(false);
    if (!response.ok) return;

    const data = (await response.json()) as { show: ShowListItem };
    const createdShowId = data.show.id;

    await fetch(`/api/slideshows/${encodeURIComponent(createdShowId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        seoIndex: showDefaults.seoIndex,
        downloadsEnabled: showDefaults.downloadsEnabled,
        subtitlesEnabled: showDefaults.subtitlesEnabled
      })
    });

    setNewTitle("");
    setShowCreateOpen(false);
    await loadShows();
    changeActiveShow(createdShowId);
  }

  async function cleanupOrphanMedia() {
    if (!activeShow) return;
    setShowSettingsMessage(null);
    const response = await fetch(
      `/api/slideshows/${encodeURIComponent(activeShow.id)}/cleanup-media`,
      { method: "POST" }
    );
    if (!response.ok) {
      setShowSettingsMessage(await response.text());
      return;
    }
    const payload = (await response.json()) as {
      cleanup: {
        scanned: number;
        deleted: number;
        keptOriginals: number;
        keptReferenced: number;
        removedDirs: number;
      };
    };
    const c = payload.cleanup;
    setShowSettingsMessage(
      t(locale, "cleanupSummary", {
        deleted: c.deleted,
        keptOriginals: c.keptOriginals,
        keptReferenced: c.keptReferenced
      }) + (c.removedDirs ? t(locale, "cleanupDirsRemoved", { n: c.removedDirs }) : "")
    );
  }

  async function rotateAccessToken() {
    if (!activeShow) return;
    const confirmed = window.confirm(t(locale, "tokenNewConfirm"));
    if (!confirmed) return;
    const response = await fetch(`/api/slideshows/${activeShow.id}/access-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    if (!response.ok) {
      setShowSettingsMessage(await response.text());
      return;
    }
    const payload = (await response.json()) as { token?: string };
    if (payload.token) setAccessTokenDraft(payload.token);
    setShowSettingsMessage(t(locale, "tokenNewDone"));
    await loadShow(activeShow.id);
  }

  async function saveAccessTokenDraft() {
    if (!activeShow) return;
    const token = accessTokenDraft.trim();
    if (!token) {
      setShowSettingsMessage(t(locale, "tokenRequired"));
      return;
    }
    setAccessTokenSaving(true);
    try {
      const response = await fetch(`/api/slideshows/${activeShow.id}/access-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token })
      });
      if (!response.ok) {
        setShowSettingsMessage(await response.text());
        return;
      }
      setShowSettingsMessage(t(locale, "tokenRestoredHint"));
      await loadShow(activeShow.id);
    } finally {
      setAccessTokenSaving(false);
    }
  }

  async function removeShow(showId: string) {
    if (publishedFolderByShowId[showId] && activeShow?.id === showId && resolveShowAccessMode(activeShow) !== "public") {
      await openShowSettings(showId);
      setSettingsTab("publish");
      setShowSettingsMessage(t(locale, "publishPrivateWithdrawBeforeDelete"));
      return;
    }
    const confirmed = window.confirm(t(locale, "deleteShowConfirm"));
    if (!confirmed) return;

    const response = await fetch(`/api/slideshows/${encodeURIComponent(showId)}`, {
      method: "DELETE"
    });

    if (!response.ok) return;

    if (activeShowId === showId) {
      setActiveShow(null);
      changeActiveShow(null);
    }

    await loadShows();
  }

  function hasFilePayload(event: React.DragEvent) {
    return Array.from(event.dataTransfer.types).includes("Files");
  }

  function computeDropSide(event: React.DragEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    return x < rect.width / 2 ? "before" : "after";
  }

  function slideDuplicateKey(slide: ShowDetail["slides"][number]) {
    if (slide.type !== "IMAGE" && slide.type !== "VIDEO") return null;
    const name = (slide.originalFileName || slide.asset?.originalFilename || "").trim().toLowerCase();
    return name || null;
  }

  function markThumbLetterbox(slideId: string, image: HTMLImageElement) {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height) return;
    const ratio = width / height;
    const target = 16 / 9;
    const hasLetterbox = Math.abs(ratio - target) / target > 0.02;
    setLetterboxBySlideId((current) =>
      current[slideId] === hasLetterbox ? current : { ...current, [slideId]: hasLetterbox }
    );
  }

  function extensionOf(name: string) {
    const match = /\.([a-z0-9]+)$/i.exec(name || "");
    return match ? match[1].toLowerCase() : "";
  }

  function isSlideMediaFile(file: File) {
    if (file.type.startsWith("image/") || file.type.startsWith("video/")) return true;
    const ext = extensionOf(file.name);
    return [
      "jpg",
      "jpeg",
      "png",
      "gif",
      "webp",
      "heic",
      "heif",
      "tif",
      "tiff",
      "bmp",
      "avif",
      "mp4",
      "mov",
      "m4v",
      "webm",
      "mkv"
    ].includes(ext);
  }

  function isAudioFile(file: File) {
    if (file.type.startsWith("audio/")) return true;
    const ext = extensionOf(file.name);
    return ["mp3", "m4a", "aac", "wav", "flac", "ogg", "aiff", "aif"].includes(ext);
  }

  function filterFilesByTarget(files: File[], target: "slide" | "track") {
    if (target === "track") {
      return files.filter((file) => isAudioFile(file));
    }
    return files.filter((file) => isSlideMediaFile(file));
  }

  async function readDirectoryEntry(
    entry: FileSystemDirectoryEntry
  ): Promise<File[]> {
    const reader = entry.createReader();
    const files: File[] = [];

    const readBatch = () =>
      new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries((batch) => resolve(batch), reject);
      });

    // Chrome returns directory entries in chunks of 100 — keep reading until empty.
    for (;;) {
      const batch = await readBatch();
      if (!batch.length) break;
      for (const child of batch) {
        if (child.isFile) {
          const file = await new Promise<File>((resolve, reject) => {
            (child as FileSystemFileEntry).file(resolve, reject);
          });
          files.push(file);
        } else if (child.isDirectory) {
          files.push(...(await readDirectoryEntry(child as FileSystemDirectoryEntry)));
        }
      }
    }

    return files;
  }

  async function fileFromEntry(entry: FileSystemFileEntry) {
    return new Promise<File>((resolve, reject) => {
      entry.file(resolve, reject);
    });
  }

  async function collectDroppedFiles(event: React.DragEvent): Promise<File[]> {
    const fileList = Array.from(event.dataTransfer.files || []);
    const items = Array.from(event.dataTransfer.items || []);

    // Snapshot entries synchronously. Calling entry.file() after an await often
    // yields only the first file in Chromium/Electron multi-file drops.
    const entries: FileSystemEntry[] = [];
    let hasDirectory = false;
    for (const item of items) {
      if (item.kind !== "file") continue;
      const entry =
        typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
      if (!entry) continue;
      entries.push(entry);
      if (entry.isDirectory) hasDirectory = true;
    }

    if (hasDirectory) {
      const collected: File[] = [];
      for (const entry of entries) {
        if (entry.isDirectory) {
          collected.push(...(await readDirectoryEntry(entry as FileSystemDirectoryEntry)));
        } else if (entry.isFile) {
          collected.push(await fileFromEntry(entry as FileSystemFileEntry));
        }
      }
      if (collected.length) return collected;
    }

    // Plain multi-file drops: FileList is the reliable source.
    if (fileList.length > 1) return fileList;
    if (fileList.length === 1 && !hasDirectory) return fileList;

    if (entries.length) {
      const collected: File[] = [];
      for (const entry of entries) {
        if (!entry.isFile) continue;
        collected.push(await fileFromEntry(entry as FileSystemFileEntry));
      }
      if (collected.length) return collected;
    }

    return fileList;
  }

  async function uploadFilesToTarget(target: "slide" | "track", files: File[]) {
    if (!activeShow || !files.length) {
      return { createdSlideIds: [] as string[], createdTrackIds: [] as string[] };
    }

    const acceptedFiles = filterFilesByTarget(files, target);
    if (!acceptedFiles.length) {
      setUploadMessage(
        target === "slide"
          ? t(locale, "onlyImagesVideos")
          : t(locale, "onlyAudio")
      );
      return { createdSlideIds: [], createdTrackIds: [] };
    }

    // Small batches + fast import (skip heavy 4K/FHD) so 500–2000 files stay responsive.
    const BATCH_SIZE = target === "slide" ? 12 : 4;
    const createdSlideIds: string[] = [];
    const createdTrackIds: string[] = [];
    let uploaded = 0;
    const total = acceptedFiles.length;
    const useFastImport = target === "slide" && total >= 8;

    setUploadProgress({ done: 0, total });
    setUploadMessage(t(locale, "uploadProgress", { done: 0, total }));

    try {
      for (let offset = 0; offset < acceptedFiles.length; offset += BATCH_SIZE) {
        const batch = acceptedFiles.slice(offset, offset + BATCH_SIZE);
        const formData = new FormData();
        formData.append("target", target);
        if (useFastImport) formData.append("importMode", "fast");
        batch.forEach((file) => formData.append("files", file));

        const response = await fetch(`/api/slideshows/${activeShow.id}/upload`, {
          method: "POST",
          body: formData
        });

        if (!response.ok) {
          const text = await response.text();
          throw new Error(text || `Upload failed (${response.status})`);
        }

        const result = (await response.json()) as {
          uploaded: number;
          createdSlides: Array<{ id?: string }>;
          createdTracks: Array<{ id?: string }>;
        };

        uploaded += result.uploaded;
        createdSlideIds.push(
          ...result.createdSlides.map((item) => item.id || "").filter(Boolean)
        );
        createdTrackIds.push(
          ...result.createdTracks.map((item) => item.id || "").filter(Boolean)
        );
        setUploadProgress({ done: uploaded, total });
        setUploadMessage(t(locale, "uploadProgress", { done: uploaded, total }));

        // Refresh the grid so users see slides appear while the import continues.
        if (target === "slide" && (uploaded === batch.length || uploaded % 36 === 0 || uploaded === total)) {
          await loadShow(activeShow.id);
        }
      }
    } catch (error) {
      if (uploaded > 0) {
        setUploadMessage(
          t(locale, "uploadPartialFailed", {
            done: uploaded,
            total,
            error: error instanceof Error ? error.message : t(locale, "unknownError")
          })
        );
        if (target === "slide" && activeShow.downloadsEnabled && createdSlideIds.length > 0) {
          scheduleBackgroundPublish(activeShow.id);
        }
        return { createdSlideIds, createdTrackIds };
      }
      throw error;
    } finally {
      if (uploaded >= total) setUploadProgress(null);
    }

    setUploadMessage(
      t(locale, "uploadSummary", {
        uploaded,
        slides: createdSlideIds.length,
        tracks: createdTrackIds.length
      })
    );
    setUploadProgress(null);

    if (target === "slide" && activeShow.downloadsEnabled && createdSlideIds.length > 0) {
      scheduleBackgroundPublish(activeShow.id);
    }

    return { createdSlideIds, createdTrackIds };
  }

  async function placeNewSlides(anchorSlideId: string, side: "before" | "after", newSlideIds: string[]) {
    if (!activeShow || !newSlideIds.length) return;

    const oldIds = activeShow.slides.map((slide) => slide.id);
    const baseIds = [...oldIds, ...newSlideIds];
    const anchorIndex = baseIds.indexOf(anchorSlideId);
    if (anchorIndex < 0) return;

    const oldOnly = baseIds.filter((id) => !newSlideIds.includes(id));
    const anchorIndexInOld = oldOnly.indexOf(anchorSlideId);
    const insertIndex = side === "before" ? anchorIndexInOld : anchorIndexInOld + 1;
    const orderedSlideIds = [...oldOnly];
    orderedSlideIds.splice(insertIndex, 0, ...newSlideIds);

    await fetch(`/api/slideshows/${activeShow.id}/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedSlideIds })
    });
  }

  async function placeNewTracks(anchorTrackId: string, side: "before" | "after", newTrackIds: string[]) {
    if (!activeShow || !newTrackIds.length) return;

    const oldIds = activeShow.tracks.map((track) => track.id);
    const baseIds = [...oldIds, ...newTrackIds];
    const anchorIndex = baseIds.indexOf(anchorTrackId);
    if (anchorIndex < 0) return;

    const oldOnly = baseIds.filter((id) => !newTrackIds.includes(id));
    const anchorIndexInOld = oldOnly.indexOf(anchorTrackId);
    const insertIndex = side === "before" ? anchorIndexInOld : anchorIndexInOld + 1;
    const orderedTrackIds = [...oldOnly];
    orderedTrackIds.splice(insertIndex, 0, ...newTrackIds);

    await fetch(`/api/slideshows/${activeShow.id}/tracks/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedTrackIds })
    });
  }

  async function autoSort(mode: "NAME" | "DATE") {
    if (!activeShow) return;

    const confirmed = window.confirm(
      t(locale, "autosortConfirm", { mode: mode === "NAME" ? t(locale, "autosortName") : t(locale, "autosortDate") })
    );
    if (!confirmed) return;

    const response = await fetch(`/api/slideshows/${activeShow.id}/autosort`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, confirm: true })
    });

    if (!response.ok) return;
    await loadShow(activeShow.id);
  }

  async function addTextSlide(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShow) return;

    const hasCustom = textSlideLayout === "CUSTOM" && textSlideHtml.trim().length > 0;
    const hasText = textSlideContent.length > 0;
    if (!hasCustom && !hasText) return;

    const textBlocks =
      textSlideLayout === "CUSTOM"
        ? null
        : ensureTextBlocks({
            textContent: textSlideContent,
            textLayout: textSlideLayout
          });

    const response = await fetch(`/api/slideshows/${activeShow.id}/slides`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "TEXT",
        textContent: textSlideContent,
        textLayout: textSlideLayout,
        textHtml: textSlideLayout === "CUSTOM" ? textSlideHtml : null,
        textCss: textSlideLayout === "CUSTOM" ? textSlideCss : null,
        textBlocks,
        originalFileName: "text-slide.txt",
        useFileNameSubtitle: false
      })
    });

    if (!response.ok) return;
    const payload = (await response.json()) as { slide?: { id?: string } };
    const newSlideId = payload.slide?.id || null;

    if (slideCreateTarget && newSlideId) {
      await placeNewSlides(slideCreateTarget.slideId, slideCreateTarget.side, [newSlideId]);
    }

    setTextSlideContent("");
    setTextSlideHtml("");
    setTextSlideCss("");
    setTextSlideLayout("CENTER");
    setSlideCreatorMode(null);
    setSlideCreateTarget(null);
    await loadShow(activeShow.id);
    await loadShows();

    if (newSlideId && textSlideLayout !== "CUSTOM") {
      setEditingTextSlideId(newSlideId);
    }
  }

  async function saveTemplate() {
    setTemplateMessage(null);

    if (!templateName.trim() || !textSlideHtml.trim()) {
      setTemplateMessage(t(locale, "templateNeedsNameHtml"));
      return;
    }

    const response = await fetch("/api/text-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: templateName.trim(),
        html: textSlideHtml,
        css: textSlideCss || null
      })
    });

    if (!response.ok) {
      setTemplateMessage(await response.text());
      return;
    }

    setTemplateName("");
    setTemplateMessage(t(locale, "templateSaved"));
    await loadTemplates();
  }

  async function removeTemplate(templateId: string) {
    const response = await fetch(`/api/text-templates/${encodeURIComponent(templateId)}`, {
      method: "DELETE"
    });

    if (!response.ok) return;
    await loadTemplates();
  }

  function applyTemplate(template: TextTemplate) {
    setTextSlideLayout("CUSTOM");
    setTextSlideHtml(template.html);
    setTextSlideCss(template.css || "");
  }

  function startEditTextSlide(slide: ShowDetail["slides"][number]) {
    setEditingTextSlideId(slide.id);
  }

  function cancelEditTextSlide() {
    setEditingTextSlideId(null);
  }

  function startEditRedirectSlide(slide: ShowDetail["slides"][number]) {
    setEditingRedirectSlideId(slide.id);
    setEditingRedirectUrl(slide.redirectUrl || "");
    setEditingRedirectMessage(null);
  }

  function cancelEditRedirectSlide() {
    setEditingRedirectSlideId(null);
    setEditingRedirectUrl("");
    setEditingRedirectMessage(null);
  }

  async function saveTextSlideCanvas(payload: {
    textContent: string;
    textLayout: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
    textBlocks: TextBlock[];
  }) {
    if (!activeShow || !editingTextSlideId) return;
    const response = await fetch(`/api/slides/${encodeURIComponent(editingTextSlideId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        textContent: payload.textContent,
        textLayout: payload.textLayout,
        textHtml: null,
        textCss: null,
        textBlocks: payload.textBlocks
      })
    });
    if (!response.ok) {
      throw new Error((await response.text()) || t(locale, "saveFailed"));
    }
    await loadShow(activeShow.id);
    setEditingTextSlideId(null);
  }

  async function duplicateTextSlide(slideId: string) {
    if (!activeShow) return;
    const slide = activeShow.slides.find((item) => item.id === slideId);
    if (!slide || slide.type !== "TEXT") return;

    const keepCustomHtml = Boolean(slide.textHtml) && !(slide.textBlocks && slide.textBlocks.length);
    const textBlocks = keepCustomHtml
      ? null
      : ensureTextBlocks({
          textBlocks: slide.textBlocks,
          textContent: slide.textContent,
          textLayout: slide.textLayout
        });

    const response = await fetch(`/api/slideshows/${activeShow.id}/slides`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "TEXT",
        textContent:
          slide.textContent ||
          (textBlocks ? textBlocks.map((block) => block.text).join("\n\n") : ""),
        textLayout: keepCustomHtml ? "CUSTOM" : "CUSTOM",
        textHtml: keepCustomHtml ? slide.textHtml : null,
        textCss: keepCustomHtml ? slide.textCss : null,
        textBlocks,
        originalFileName: "text-slide.txt",
        useFileNameSubtitle: false,
        durationMs: slide.durationMs,
        transitionMs: slide.transitionMs
      })
    });
    if (!response.ok) {
      throw new Error((await response.text()) || t(locale, "duplicateFailed"));
    }
    const payload = (await response.json()) as { slide?: { id?: string } };
    const newSlideId = payload.slide?.id;
    if (newSlideId) {
      await placeNewSlides(slideId, "after", [newSlideId]);
    }
    await loadShow(activeShow.id);
    await loadShows();
    if (newSlideId) setEditingTextSlideId(newSlideId);
  }

  async function saveEditedRedirectSlide(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShow || !editingRedirectSlideId) return;

    const response = await fetch(`/api/slides/${encodeURIComponent(editingRedirectSlideId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        redirectUrl: editingRedirectUrl.trim() || null
      })
    });

    if (!response.ok) {
      setEditingRedirectMessage(await response.text());
      return;
    }

    setEditingRedirectMessage(t(locale, "redirectSaved"));
    await loadShow(activeShow.id);
  }

  async function addRedirectSlide(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShow || !redirectSlideUrl.trim()) return;

    const response = await fetch(`/api/slideshows/${activeShow.id}/slides`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "REDIRECT",
        redirectUrl: redirectSlideUrl.trim(),
        originalFileName: "redirect-slide.url"
      })
    });

    if (!response.ok) return;
    const payload = (await response.json()) as { slide?: { id?: string } };
    const newSlideId = payload.slide?.id || null;

    if (slideCreateTarget && newSlideId) {
      await placeNewSlides(slideCreateTarget.slideId, slideCreateTarget.side, [newSlideId]);
    }

    setRedirectSlideUrl("");
    setSlideCreatorMode(null);
    setSlideCreateTarget(null);
    await loadShow(activeShow.id);
    await loadShows();
  }

  function startInlineTitleEdit(slide: ShowDetail["slides"][number]) {
    const defaultLabel = formatMediaLabel(slide.originalFileName || slide.asset?.originalFilename || "");
    setEditingSlideTitleId(slide.id);
    setEditingSlideTitleValue(slide.customSubtitle || resolveSlideSubtitle(slide) || defaultLabel || "");
  }

  function cancelInlineTitleEdit() {
    setEditingSlideTitleId(null);
    setEditingSlideTitleValue("");
  }

  async function saveInlineTitleEdit(slideId: string) {
    if (!activeShow) return;

    const next = editingSlideTitleValue.trim();
    const response = await fetch(`/api/slides/${encodeURIComponent(slideId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customSubtitle: next || null,
        subtitleMode: "CUSTOM"
      })
    });

    if (!response.ok) {
      setUploadMessage(await response.text());
      return;
    }
    await loadShow(activeShow.id);
    cancelInlineTitleEdit();
  }

  async function changeSubtitleMode(slide: ShowDetail["slides"][number], mode: SubtitleMode) {
    if (!activeShow) return;
    if (mode === "CUSTOM" && !slide.customSubtitle?.trim()) {
      startInlineTitleEdit(slide);
      return;
    }
    const response = await fetch(`/api/slides/${encodeURIComponent(slide.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subtitleMode: mode })
    });
    if (response.ok) await loadShow(activeShow.id);
    else setUploadMessage(await response.text());
  }

  function openYouTubeDialog(
    { target = null, slide }: { target?: typeof slideCreateTarget; slide?: ShowDetail["slides"][number] } = {}
  ) {
    setEditingYouTubeSlideId(slide?.id ?? null);
    setYoutubeUrl(slide?.youtubeId ? slide.youtubeUrl ?? youtubeWatchUrl(slide.youtubeId).href : "");
    setYoutubeError("");
    setSlideCreateTarget(target);
    setSlideInsertMenuTarget(null);
    setSlideCreatorMode("YOUTUBE");
  }

  function cancelSlideInsert() {
    setSlideInsertMenuTarget(null);
    slideInsertMenuButton.current?.focus({ preventScroll: true });
  }

  function closeYouTubeDialog() {
    setSlideCreatorMode(null);
    setSlideCreateTarget(null);
    setEditingYouTubeSlideId(null);
  }

  async function saveYouTubeSlide(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShow || youtubeBusy) return;
    const link = parseYouTubeLink(youtubeUrl);
    if (!link) {
      setYoutubeError(t(locale, "youtubeInvalid"));
      return;
    }
    setYoutubeBusy(true);
    setYoutubeError("");
    try {
      const endpoint = editingYouTubeSlideId
        ? `/api/slides/${encodeURIComponent(editingYouTubeSlideId)}`
        : `/api/slideshows/${encodeURIComponent(activeShow.id)}/slides`;
      const response = await fetch(endpoint, {
        method: editingYouTubeSlideId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ youtubeUrl: link.url })
      });
      if (!response.ok) throw new Error(await response.text());
      const { slide } = await response.json() as { slide: { id: string } };
      if (selectedShowId.current !== activeShow.id) return;
      if (!editingYouTubeSlideId && slideCreateTarget) {
        await placeNewSlides(slideCreateTarget.slideId, slideCreateTarget.side, [slide.id]);
      }
      previewStartSlideId.current = slide.id;
      closeYouTubeDialog();
      await loadShow(activeShow.id);
      await loadShows();
    } catch (error) {
      setYoutubeError(error instanceof Error ? error.message : t(locale, "unknownError"));
    } finally {
      setYoutubeBusy(false);
    }
  }

  async function saveVideoPoster(form: FormData) {
    if (!posterSlide || !activeShow) return;
    const response = await fetch(`/api/slides/${encodeURIComponent(posterSlide.id)}/poster`, { method: "POST", body: form });
    if (!response.ok) throw new Error(t(locale, "posterFailed"));
    previewStartSlideId.current = posterSlide.id;
    setPosterSlide(null);
    await loadShow(activeShow.id);
  }

  async function saveImageCrop(crop: { x: number; y: number; zoom: number }) {
    if (!activeShow || !cropSlide) return;

    const response = await fetch(`/api/slides/${encodeURIComponent(cropSlide.id)}/crop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(crop)
    });

    if (!response.ok) {
      throw new Error(await response.text());
    }

    const slideId = cropSlide.id;
    setCropSlide(null);
    focusEditorPreview(slideId);
    await loadShow(activeShow.id);
    setUploadMessage(t(locale, "cropSaved"));
  }

  async function removeSlide(slideId: string) {
    if (!activeShow) return;

    const confirmed = window.confirm(t(locale, "removeSlideConfirm"));
    if (!confirmed) return;

    const response = await fetch(`/api/slides/${encodeURIComponent(slideId)}`, {
      method: "DELETE"
    });

    if (!response.ok) {
      setUploadMessage(
        t(locale, "removeSlideFailed", {
          error: (await response.text()) || `HTTP ${response.status}`
        })
      );
      return;
    }
    setSelectedSlideIds((current) => current.filter((id) => id !== slideId));
    if (previewStartSlideId.current === slideId) previewStartSlideId.current = null;
    await loadShow(activeShow.id);
    await loadShows();
  }

  async function removeSlidesBulk(mode: "selected" | "all") {
    if (!activeShow || bulkSlidesBusy) return;
    const ids =
      mode === "all"
        ? activeShow.slides.map((slide) => slide.id)
        : selectedSlideIds.filter((id) => activeShow.slides.some((slide) => slide.id === id));
    if (!ids.length) return;

    const confirmed = window.confirm(
      mode === "all"
        ? t(locale, "removeAllConfirm", { n: ids.length })
        : ids.length === 1
          ? t(locale, "removeSlideConfirm")
          : t(locale, "removeSelectedConfirm", { n: ids.length })
    );
    if (!confirmed) return;

    setBulkSlidesBusy(true);
    setUploadMessage(t(locale, "removeBulkWorking"));
    try {
      const response = await fetch(`/api/slideshows/${activeShow.id}/slides/remove`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slideIds: mode === "all" ? "all" : ids })
      });
      if (!response.ok) {
        throw new Error((await response.text()) || `HTTP ${response.status}`);
      }
      const result = (await response.json()) as { removed?: number };
      setSelectedSlideIds([]);
      setSelectionAnchorId(null);
      previewStartSlideId.current = null;
      await loadShow(activeShow.id);
      await loadShows();
      setUploadMessage(t(locale, "removeSelectedDone", { n: result.removed ?? ids.length }));
    } catch (error) {
      setUploadMessage(
        t(locale, "removeSlideFailed", {
          error: error instanceof Error ? error.message : t(locale, "unknownError")
        })
      );
      await loadShow(activeShow.id);
      await loadShows();
    } finally {
      setBulkSlidesBusy(false);
    }
  }

  async function removeSelectedSlides() {
    await removeSlidesBulk("selected");
  }

  async function removeAllSlides() {
    await removeSlidesBulk("all");
  }

  async function applyCaptionToSelected() {
    if (!activeShow || selectedSlideIds.length === 0 || bulkSlidesBusy) return;
    const ids = selectedSlideIds.filter((id) =>
      activeShow.slides.some((slide) => slide.id === id && slide.type !== "TEXT" && slide.type !== "REDIRECT")
    );
    if (!ids.length) {
      setUploadMessage(t(locale, "bulkCaptionNone"));
      return;
    }

    const next = bulkCaptionValue.trim();
    setBulkSlidesBusy(true);
    setUploadMessage(t(locale, "bulkCaptionProgress", { done: 0, total: ids.length }));
    let done = 0;
    try {
      for (const id of ids) {
        const response = await fetch(`/api/slides/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customSubtitle: next || null,
            subtitleMode: next ? "CUSTOM" : "NONE"
          })
        });
        if (!response.ok) {
          throw new Error((await response.text()) || `HTTP ${response.status}`);
        }
        done += 1;
        setUploadMessage(t(locale, "bulkCaptionProgress", { done, total: ids.length }));
      }
      await loadShow(activeShow.id);
      setUploadMessage(t(locale, "bulkCaptionDone", { n: done }));
    } catch (error) {
      setUploadMessage(
        t(locale, "bulkCaptionFailed", {
          error: error instanceof Error ? error.message : t(locale, "unknownError")
        })
      );
      await loadShow(activeShow.id);
    } finally {
      setBulkSlidesBusy(false);
    }
  }

  function moveSlideIds(
    orderedIds: string[],
    movingIds: string[],
    targetId: string,
    side: "before" | "after"
  ) {
    const movingSet = new Set(movingIds);
    const block = orderedIds.filter((id) => movingSet.has(id));
    if (!block.length) return orderedIds;
    if (block.includes(targetId)) return orderedIds;

    const remaining = orderedIds.filter((id) => !movingSet.has(id));
    const targetIndex = remaining.indexOf(targetId);
    if (targetIndex < 0) return orderedIds;

    const insertAt = side === "before" ? targetIndex : targetIndex + 1;
    return [...remaining.slice(0, insertAt), ...block, ...remaining.slice(insertAt)];
  }

  function clearSlideDragState() {
    setDragSlideId(null);
    setDropSlideId(null);
    setDropSlideSide(null);
  }

  function toggleSlideSelection(slideId: string, additive: boolean) {
    setSelectedSlideIds((current) => {
      if (additive) {
        return current.includes(slideId)
          ? current.filter((id) => id !== slideId)
          : [...current, slideId];
      }
      return [slideId];
    });
    setSelectionAnchorId(slideId);
  }

  function selectSlideRange(toSlideId: string) {
    if (!activeShow) return;
    const ids = activeShow.slides.map((slide) => slide.id);
    const anchorId = selectionAnchorId && ids.includes(selectionAnchorId) ? selectionAnchorId : toSlideId;
    const fromIndex = ids.indexOf(anchorId);
    const toIndex = ids.indexOf(toSlideId);
    if (fromIndex < 0 || toIndex < 0) return;
    const start = Math.min(fromIndex, toIndex);
    const end = Math.max(fromIndex, toIndex);
    setSelectedSlideIds(ids.slice(start, end + 1));
    if (!selectionAnchorId) setSelectionAnchorId(anchorId);
  }

  async function reorderSlides(
    movingIds: string[],
    targetSlideId: string,
    side: "before" | "after"
  ) {
    if (!activeShow || !movingIds.length) return;

    const uniqueMovingIds = movingIds.filter(
      (id, index) => movingIds.indexOf(id) === index
    );
    if (uniqueMovingIds.length === 1 && uniqueMovingIds[0] === targetSlideId) return;

    const currentIds = activeShow.slides.map((slide) => slide.id);
    const nextIds = moveSlideIds(currentIds, uniqueMovingIds, targetSlideId, side);
    if (nextIds.join("\0") === currentIds.join("\0")) return;

    const idToSlide = new Map(activeShow.slides.map((slide) => [slide.id, slide]));
    const nextSlides = nextIds
      .map((id) => idToSlide.get(id))
      .filter((slide): slide is NonNullable<typeof slide> => Boolean(slide));

    setActiveShow({ ...activeShow, slides: nextSlides });

    const response = await fetch(`/api/slideshows/${activeShow.id}/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedSlideIds: nextIds })
    });

    if (!response.ok) {
      await loadShow(activeShow.id);
      return;
    }

    await loadShow(activeShow.id);
  }

  async function reorderTracks(fromTrackId: string, toTrackId: string) {
    if (!activeShow || fromTrackId === toTrackId) return;

    const tracks = [...activeShow.tracks];
    const fromIndex = tracks.findIndex((track) => track.id === fromTrackId);
    const toIndex = tracks.findIndex((track) => track.id === toTrackId);

    if (fromIndex < 0 || toIndex < 0) return;

    const [moved] = tracks.splice(fromIndex, 1);
    tracks.splice(toIndex, 0, moved);

    setActiveShow({ ...activeShow, tracks });

    const response = await fetch(`/api/slideshows/${activeShow.id}/tracks/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedTrackIds: tracks.map((track) => track.id) })
    });

    if (!response.ok) {
      await loadShow(activeShow.id);
      return;
    }

    await loadShow(activeShow.id);
  }

  async function handleSlidesAppendDrop(event: React.DragEvent<HTMLElement>) {
    event.preventDefault();
    if (!activeShow) return;
    if (
      dragSlideId ||
      event.dataTransfer.types.includes("text/slide-id") ||
      event.dataTransfer.types.includes("application/x-slideshow-slide-ids")
    ) {
      return;
    }
    if (!hasFilePayload(event)) return;
    setSlideFileDropActive(false);
    setSlideFileDropTarget(null);

    const droppedFiles = await collectDroppedFiles(event);
    if (!droppedFiles.length) return;

    try {
      setUploadMessage(t(locale, "uploadRunning"));
      await uploadFilesToTarget("slide", droppedFiles);
      await loadShow(activeShow.id);
      await loadShows();
    } catch (error) {
      setUploadMessage(t(locale, "uploadFailed", { error: error instanceof Error ? error.message : t(locale, "unknownError") }));
    }
  }

  async function handleTracksAppendDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!activeShow || !hasFilePayload(event)) return;
    if (dragTrackId) return;
    setTrackFileDropActive(false);
    setTrackFileDropTarget(null);

    const droppedFiles = await collectDroppedFiles(event);
    if (!droppedFiles.length) return;

    try {
      setUploadMessage(t(locale, "uploadRunning"));
      await uploadFilesToTarget("track", droppedFiles);
      await loadShow(activeShow.id);
      await loadShows();
    } catch (error) {
      setUploadMessage(t(locale, "uploadFailed", { error: error instanceof Error ? error.message : t(locale, "unknownError") }));
    }
  }

  async function handleSlideItemDrop(
    event: React.DragEvent<HTMLElement>,
    anchorSlideId: string
  ) {
    if (!activeShow) return;
    event.preventDefault();
    event.stopPropagation();

    const side = dropSlideSide || computeDropSide(event);
    const rawIds = event.dataTransfer.getData("application/x-slideshow-slide-ids");
    let movingIds: string[] = [];
    if (rawIds) {
      try {
        const parsed = JSON.parse(rawIds) as unknown;
        if (Array.isArray(parsed)) {
          movingIds = parsed.filter((value): value is string => typeof value === "string");
        }
      } catch {
        movingIds = [];
      }
    }

    const draggedSlideId =
      dragSlideId ||
      event.dataTransfer.getData("text/slide-id") ||
      event.dataTransfer.getData("text/plain") ||
      null;

    if (!movingIds.length && draggedSlideId) {
      movingIds =
        selectedSlideIds.includes(draggedSlideId) && selectedSlideIds.length > 1
          ? selectedSlideIds
          : [draggedSlideId];
    }

    const validMovingIds = movingIds.filter((id) =>
      activeShow.slides.some((slide) => slide.id === id)
    );

    if (validMovingIds.length) {
      await reorderSlides(validMovingIds, anchorSlideId, side);
      clearSlideDragState();
      return;
    }

    if (!hasFilePayload(event)) return;

    const droppedFiles = await collectDroppedFiles(event);
    if (!droppedFiles.length) return;

    setSlideFileDropTarget({ slideId: anchorSlideId, side });

    try {
      setUploadMessage(t(locale, "uploadRunning"));
      const uploadResult = await uploadFilesToTarget("slide", droppedFiles);
      await placeNewSlides(anchorSlideId, side, uploadResult.createdSlideIds);
      await loadShow(activeShow.id);
      await loadShows();
    } catch (error) {
      setUploadMessage(t(locale, "uploadFailed", { error: error instanceof Error ? error.message : t(locale, "unknownError") }));
    } finally {
      setSlideFileDropTarget(null);
      setSlideFileDropActive(false);
      clearSlideDragState();
    }
  }

  async function handleTrackItemDrop(
    event: React.DragEvent<HTMLDivElement>,
    anchorTrackId: string
  ) {
    if (!activeShow) return;
    event.preventDefault();

    if (dragTrackId) {
      await reorderTracks(dragTrackId, anchorTrackId);
      setDragTrackId(null);
      setDropTrackId(null);
      return;
    }

    if (!hasFilePayload(event)) return;

    const side = computeDropSide(event);
    const droppedFiles = await collectDroppedFiles(event);
    if (!droppedFiles.length) return;

    setTrackFileDropTarget({ trackId: anchorTrackId, side });

    try {
      setUploadMessage(t(locale, "uploadRunning"));
      const uploadResult = await uploadFilesToTarget("track", droppedFiles);
      await placeNewTracks(anchorTrackId, side, uploadResult.createdTrackIds);
      await loadShow(activeShow.id);
      await loadShows();
    } catch (error) {
      setUploadMessage(t(locale, "uploadFailed", { error: error instanceof Error ? error.message : t(locale, "unknownError") }));
    } finally {
      setTrackFileDropTarget(null);
      setTrackFileDropActive(false);
    }
  }

  async function onPickMediaFiles(event: React.ChangeEvent<HTMLInputElement>) {
    if (!activeShow) return;
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) {
      setUploadMessage(t(locale, "onlyImagesVideos"));
      return;
    }

    try {
      setUploadMessage(t(locale, "uploadProgress", { done: 0, total: files.length }));
      const result = await uploadFilesToTarget("slide", files);
      if (pendingMediaInsertTarget && result.createdSlideIds.length) {
        await placeNewSlides(
          pendingMediaInsertTarget.slideId,
          pendingMediaInsertTarget.side,
          result.createdSlideIds
        );
      }
      await loadShow(activeShow.id);
      await loadShows();
    } catch (error) {
      setUploadMessage(t(locale, "uploadFailed", { error: error instanceof Error ? error.message : t(locale, "unknownError") }));
    } finally {
      setPendingMediaInsertTarget(null);
    }
  }

  function startInsertMediaAt(target: { slideId: string; side: "before" | "after" }) {
    setPendingMediaInsertTarget(target);
    setSlideInsertMenuTarget(null);
    mediaPickerRef.current?.click();
  }

  function startInsertTextAt(target: { slideId: string; side: "before" | "after" }) {
    setSlideCreateTarget(target);
    setSlideCreatorMode("TEXT");
    setSlideInsertMenuTarget(null);
  }

  function startInsertRedirectAt(target: { slideId: string; side: "before" | "after" }) {
    setSlideCreateTarget(target);
    setSlideCreatorMode("REDIRECT");
    setSlideInsertMenuTarget(null);
  }

  async function removeTrack(trackId: string) {
    if (!activeShow) return;

    const confirmed = window.confirm(t(locale, "removeAudioConfirm"));
    if (!confirmed) return;

    const response = await fetch(`/api/tracks/${encodeURIComponent(trackId)}`, {
      method: "DELETE"
    });

    if (!response.ok) return;
    await loadShow(activeShow.id);
    await loadShows();
  }

  useEffect(() => {
    void loadSession();
  }, []);

  useEffect(() => {
    document.title = APP_TITLE;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      setLocale(detectPreferredLocale());
    } catch {
      setLocale(DEFAULT_LOCALE);
    } finally {
      setLocaleReady(true);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !localeReady) return;
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    document.documentElement.lang = locale;
    setBrandHtmlDraft((current) => {
      const trimmed = current.trim();
      if (!trimmed || trimmed === DEFAULT_BRAND_HTML_EN || trimmed === DEFAULT_BRAND_HTML_DE) {
        return defaultBrandHtml(locale);
      }
      return current;
    });
  }, [locale, localeReady]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(SHOW_DEFAULTS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<ShowDefaults>;
      setShowDefaults((current) => ({
        seoIndex: parsed.seoIndex ?? current.seoIndex,
        downloadsEnabled: parsed.downloadsEnabled ?? current.downloadsEnabled,
        subtitlesEnabled: parsed.subtitlesEnabled ?? current.subtitlesEnabled,
        autosortMode: parsed.autosortMode === "DATE" ? "DATE" : "NAME"
      }));
    } catch {
      // Ignore malformed local settings.
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SHOW_DEFAULTS_STORAGE_KEY, JSON.stringify(showDefaults));
  }, [showDefaults]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setLocationOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(PUBLISH_SETTINGS_STORAGE_KEY);
      const parsed = JSON.parse(raw ?? "{}") as Partial<PublishTargetSettings>;
      if (typeof parsed.siteUrl === "string" && parsed.siteUrl.trim()) {
        setPublishSiteUrl(parsed.siteUrl.trim());
      }
      if (typeof parsed.apiKey === "string") {
        setPublishApiKey(parsed.apiKey);
      }
      if (typeof parsed.showPublicBaseUrl === "string" && parsed.showPublicBaseUrl.trim()) {
        setShowPublicBaseUrl(parsed.showPublicBaseUrl.trim());
      }
    } catch {
      // Ignore malformed publish settings.
    }

    try {
      const publishedRaw = window.localStorage.getItem(PUBLISHED_URLS_STORAGE_KEY);
      if (publishedRaw) {
        const parsedPublished = JSON.parse(publishedRaw) as Record<string, string>;
        if (parsedPublished && typeof parsedPublished === "object") {
          setPublishedFolderByShowId(parsedPublished);
        }
      }
    } catch {
      // Ignore malformed published URL map.
    }

    try {
      const parsed = JSON.parse(window.localStorage.getItem(PUBLISHED_REVISIONS_STORAGE_KEY) ?? "{}");
      if (parsed && typeof parsed === "object") setPublishedRevisions(parsed);
    } catch {
      // Older sessions may have links without saved revisions.
    }
  }, []);

  useEffect(() => {
    if (!sessionUser) return;
    void loadShows({ focusInitialShow: true });
    void loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionUser?.id]);

  useEffect(() => {
    if (!sessionUser || !activeShowId) {
      setActiveShow(null);
      cancelInlineTitleEdit();
      previewStartSlideId.current = null;
      setSharePanelOpen(false);
      setMediaTab("slides");
      setSlideCreatorMode(null);
      setSlideInsertMenuTarget(null);
      setPendingMediaInsertTarget(null);
      setSlideCreateTarget(null);
      return;
    }

    cancelInlineTitleEdit();
    setPosterSlide(null);
    previewStartSlideId.current = null;
    setSharePanelOpen(false);
    setMediaTab("slides");
    setSlideCreatorMode(null);
    setSlideInsertMenuTarget(null);
    setPendingMediaInsertTarget(null);
    setSlideCreateTarget(null);
    setShowSettingsMessage(null);
    setVideoExportResult(null);
    setWebExportResult(null);
    setWebPublishResult(null);
    void loadShow(activeShowId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeShowId, sessionUser?.id]);

  useEffect(() => {
    if (!activeShow) return;
    setShowEditTitle(activeShow.title);
    setShowEditSlug(activeShow.slug);
  }, [activeShow?.id, activeShow?.title, activeShow?.slug]);

  useEffect(() => {
    function handlePlayerMessage(event: MessageEvent) {
      if (event.source !== playerFrame.current?.contentWindow || event.origin !== window.location.origin) return;
      if (event.data?.type === "slideshow-pro-fullscreen") {
        setPlayerFullscreen(event.data.mode === "css" && Boolean(event.data.active));
      }
      if (event.data?.type === "slideshow-pro-editor-share") setSharePanelOpen(true);
    }
    window.addEventListener("message", handlePlayerMessage);
    return () => window.removeEventListener("message", handlePlayerMessage);
  }, []);

  useEffect(() => {
    const showId = activeShow?.id;
    const slides = activeShow?.slides.filter((slide) =>
      slide.type === "VIDEO" && !slide.posterUrl && slide.asset && !attemptedPosters.current.has(slide.id)
    );
    if (!showId || !slides?.length) return;
    let cancelled = false;

    async function addMissingPosters(showId: string) {
      let updated = false;
      for (const slide of slides || []) {
        if (cancelled) return;
        const body = new FormData();
        body.set("automatic", "1");
        try {
          const response = await fetch(`/api/slides/${encodeURIComponent(slide.id)}/poster`, { method: "POST", body });
          if (cancelled) return;
          attemptedPosters.current.add(slide.id);
          if (response.ok) updated = true;
        } catch {
          attemptedPosters.current.add(slide.id);
        }
      }
      if (!cancelled && updated) await loadShow(showId);
    }
    void addMissingPosters(showId);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeShow?.id, activeShow?.slides]);

  useEffect(() => {
    if (!showSettingsOpen || !activeShow) return;
    void loadAccessLogs(activeShow.id);
    void loadWpAnalytics(activeShow.slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettingsOpen, activeShow?.id]);

  useEffect(() => {
    if (!showSettingsOpen) return;
    function centerSettingsDialog() {
      settingsDrag.current = null;
      setSettingsOffset({ x: 0, y: 0 });
    }
    window.addEventListener("resize", centerSettingsDialog);
    return () => window.removeEventListener("resize", centerSettingsDialog);
  }, [showSettingsOpen]);

  if (sessionLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        {t(locale, "starting")}
      </main>
    );
  }

  if (!sessionUser) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-sm text-slate-400">
        {t(locale, "startFailed")}
      </main>
    );
  }

  const query = showSearch.trim().toLocaleLowerCase(locale);
  const filteredShows = shows.filter((show) => show.title.toLocaleLowerCase(locale).includes(query));
  const savedOnlineUrl = activeShow ? publishedFolderByShowId[activeShow.id] : undefined;
  const onlineUrl = typeof savedOnlineUrl === "string" ? savedOnlineUrl.trim() : "";
  const lastPublish = activeShow ? publishedRevisions[activeShow.id] : undefined;
  const publishedRevision = lastPublish?.folderUrl === onlineUrl ? lastPublish.revision : undefined;
  const needsUpload = Boolean(activeShow?.publishRevision && (onlineUrl
    ? publishedRevision !== activeShow.publishRevision
    : activeShow.slides.length > 0 || activeShow.tracks.length > 0));
  const uploadNotice = needsUpload ? t(locale, onlineUrl && !publishedRevision ? "onlineRevisionUnknown" : "onlineChangesPending") : "";

  return (
    <LocaleProvider locale={locale}>
    <main className="min-h-screen w-full bg-slate-950 px-4 py-4 text-slate-100 md:px-6">
      <header className="mb-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="grid items-center gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={DEFAULT_BRAND_LOGO_URL} alt="" className="h-8 w-8 shrink-0 object-contain" />
            <h1 className="truncate text-lg font-semibold">{APP_TITLE}</h1>
          </div>
          {activeShow && (
            <>
              <h2 className="break-words text-center text-xl font-semibold">{activeShow.title}</h2>
              <div className="flex flex-wrap justify-end gap-2">
                {onlineUrl && (
                  <Button
                    onClick={() => window.open(onlineUrl, "_blank", "noopener,noreferrer")}
                    className={needsUpload ? "bg-red-700 hover:bg-red-600" : undefined}
                    title={uploadNotice || onlineUrl}
                    aria-describedby={needsUpload ? "online-publish-status" : undefined}
                  >
                    {t(locale, "publicView")}
                  </Button>
                )}
                <span id="online-publish-status" role="status" className="sr-only">{uploadNotice}</span>
                <Button variant="outline" onClick={() => setSharePanelOpen((current) => !current)}>
                  {t(locale, "share")}
                </Button>
              </div>
            </>
          )}
        </div>
        {activeShow && <>
          {onlineUrl && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-400">{t(locale, "onlineLink")}:</span>
              <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr),auto] overflow-hidden rounded border border-slate-700 bg-slate-950">
                <input
                  readOnly
                  aria-label={t(locale, "onlineLink")}
                  value={onlineUrl}
                  className="w-full bg-transparent px-2 py-1.5 text-xs text-slate-200 outline-none"
                />
                <button
                  type="button"
                  className="border-l border-slate-700 px-2 text-slate-200 hover:bg-slate-800"
                  aria-label={t(locale, "copy")}
                  title={t(locale, "copy")}
                  onClick={() => void copyText(onlineUrl)}
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden="true">
                    <rect x="9" y="9" width="11" height="11" rx="2" />
                    <path d="M5 15V5a1 1 0 0 1 1-1h10" />
                  </svg>
                </button>
              </div>
            </div>
          )}
          {(uploadMessage || uploadProgress) && (
            <div className="mt-3 space-y-1.5">
              {uploadMessage && <p className="text-xs text-slate-300">{uploadMessage}</p>}
              {uploadProgress && uploadProgress.total > 0 && (
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-cyan-400 transition-[width] duration-200"
                    style={{
                      width: `${Math.max(2, Math.round((uploadProgress.done / uploadProgress.total) * 100))}%`
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </>}
      </header>

      <div className="mb-4 grid items-stretch gap-4 lg:grid-cols-[minmax(240px,340px)_minmax(0,1fr)]">
        <div className="relative min-w-0">
          <aside className="flex max-h-80 flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 lg:absolute lg:inset-0 lg:max-h-none">
            <div className="flex shrink-0 items-center gap-2">
              <Input type="search" value={showSearch} onChange={(event) => setShowSearch(event.target.value)}
                placeholder={t(locale, "searchShows")} aria-label={t(locale, "searchShows")}
                className="min-w-0 border-slate-700 bg-slate-950" />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-md border border-slate-700 px-2.5 py-1.5 text-sm hover:bg-slate-800"
                  onClick={() => setShowCreateOpen(true)}
                  title={t(locale, "newShow")}
                >
                  +
                </button>
                <button
                  type="button"
                  className="rounded-md border border-slate-700 px-2.5 py-1.5 text-sm hover:bg-slate-800"
                  onClick={() => setDefaultsDialogOpen(true)}
                  title={t(locale, "defaults")}
                >
                  ⚙
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
              {filteredShows.map((show) => (
                <div key={show.id} className="grid grid-cols-[1fr,auto] gap-2">
                  <button
                    type="button"
                    onClick={(event) => selectShowFromList(show.id, event.currentTarget)}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                      activeShowId === show.id
                        ? "border-cyan-400 bg-cyan-500/20"
                        : "border-slate-700 bg-slate-950 hover:bg-slate-800"
                    }`}
                  >
                    <div className="font-medium">{show.title}</div>
                    <div className="text-xs text-slate-400">
                      {show._count.slides} {t(locale, "slides")} · {show._count.tracks} {t(locale, "songs")}
                      {show.seoIndex ? ` · SEO ${t(locale, "seoOn")}` : ""}
                    </div>
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border border-slate-700 px-2 text-sm hover:bg-slate-800"
                    title={t(locale, "showSettings")}
                    onClick={() => void openShowSettings(show.id)}
                  >
                    ⚙
                  </button>
                </div>
              ))}
              {filteredShows.length === 0 && (
                <div className="text-sm text-slate-400">{t(locale, shows.length ? "noMatchingShows" : "noShows")}</div>
              )}
            </div>
          </aside>
        </div>

        <section className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          {webPublishBusy && webPublishProgress && (
            <div className="mb-3 grid gap-1 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                <span className="truncate">{webPublishProgress.message}</span>
                <span className="shrink-0 tabular-nums">
                  {Math.max(0, Math.min(100, webPublishProgress.percent))}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-slate-800">
                <div
                  className={`h-full transition-[width] duration-300 ${
                    webPublishProgress.stage === "originals" || webPublishProgress.stage === "show_ready"
                      ? "bg-emerald-500"
                      : "bg-cyan-500"
                  }`}
                  style={{ width: `${Math.max(2, Math.min(100, webPublishProgress.percent))}%` }}
                />
              </div>
              {webPublishProgress.stage === "originals" &&
                typeof webPublishProgress.originalsDone === "number" &&
                typeof webPublishProgress.total === "number" && (
                  <p className="text-[11px] text-slate-500">
                    {t(locale, "publishOriginalsProgress", {
                      done: webPublishProgress.originalsDone,
                      total: webPublishProgress.total
                    })}
                  </p>
                )}
            </div>
          )}
          {activeShow ? (
            <div className="aspect-video w-full">
              <iframe
                key={activeShow.id}
                ref={playerFrame}
                title={activeShow.title}
                src={`/api/slideshows/${encodeURIComponent(activeShow.id)}/preview?revision=${previewRevision}`}
                sandbox="allow-scripts allow-same-origin allow-downloads allow-popups"
                allow="autoplay; fullscreen"
                allowFullScreen
                onLoad={(event) => {
                  setPlayerFullscreen(false);
                  focusPlayerForSelectedShow(activeShow.id, event.currentTarget);
                  if (previewStartSlideId.current) {
                    focusEditorPreview(previewStartSlideId.current, document.activeElement === playerFrame.current);
                  }
                }}
                className={playerFullscreen
                  ? "fixed inset-0 z-[100] h-[100dvh] w-full bg-black"
                  : "block h-full w-full rounded-xl bg-black"}
              />
            </div>
          ) : (
            <div className="flex min-h-[300px] items-center justify-center text-slate-400">
              {t(locale, "pickOrCreate")}
            </div>
          )}
        </section>
      </div>

      {posterSlide && (
        <VideoPosterDialog
          key={posterSlide.id}
          locale={locale}
          videoUrl={posterSlide.asset?.webFhdUrl || posterSlide.asset?.local4kUrl || posterSlide.asset?.originalUrl}
          posterUrl={posterSlide.posterUrl}
          youtube={Boolean(posterSlide.youtubeId)}
          onSave={saveVideoPoster}
          onClose={() => setPosterSlide(null)}
        />
      )}

      {cropSlide?.asset?.originalUrl && (
        <ImageCropDialog
          imageUrl={cropSlide.asset.originalUrl}
          title={cropSlide.customSubtitle || formatMediaLabel(cropSlide.originalFileName || cropSlide.asset.originalFilename) || t(locale, "imageFallback")}
          initialCrop={{
            x: cropSlide.cropX ?? 0.5,
            y: cropSlide.cropY ?? 0.5,
            zoom: cropSlide.cropZoom ?? 1
          }}
          onClose={() => setCropSlide(null)}
          onSave={saveImageCrop}
        />
      )}

      {activeShow && (
        <section className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Button
                variant={mediaTab === "slides" ? "default" : "outline"}
                size="sm"
                onClick={() => setMediaTab("slides")}
              >
                {t(locale, "slides")}
              </Button>
              <Button
                variant={mediaTab === "audio" ? "default" : "outline"}
                size="sm"
                onClick={() => setMediaTab("audio")}
              >
                {t(locale, "audio")}
              </Button>
              <Button
                type="button"
                variant={needsUpload ? "default" : "outline"}
                size="sm"
                className={needsUpload ? "ml-auto publish-upload-pending" : "ml-auto"}
                aria-describedby={needsUpload ? "online-publish-status" : undefined}
                disabled={webPublishBusy || settingsSaving || subtitlePresetBusy || !activeShow}
                onClick={() => void publishCurrentShow()}
              >
                {webPublishBusy ? t(locale, "publishBusy") : t(locale, "uploadNow")}
              </Button>
            </div>

            {mediaTab === "slides" && (
              <>
            <div
              className={`mb-3 rounded-lg border border-dashed px-3 py-3 text-xs ${
                slideFileDropActive ? "border-cyan-400 bg-cyan-500/10 text-cyan-200" : "border-slate-700 text-slate-400"
              }`}
              onDragEnter={(event) => {
                if (!hasFilePayload(event)) return;
                event.preventDefault();
                setSlideFileDropActive(true);
              }}
              onDragOver={(event) => {
                if (!hasFilePayload(event)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
                setSlideFileDropActive(true);
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setSlideFileDropActive(false);
              }}
              onDrop={(event) => void handleSlidesAppendDrop(event)}
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5 font-medium text-slate-100 hover:border-cyan-400 hover:text-cyan-100"
                  onClick={() => {
                    setPendingMediaInsertTarget(null);
                    mediaPickerRef.current?.click();
                  }}
                >
                  {t(locale, "dropSlidesBrowse")}
                </button>
                <button
                  type="button"
                  className="rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5 font-medium text-slate-100 hover:border-cyan-400 hover:text-cyan-100"
                  onClick={() => {
                    setPendingMediaInsertTarget(null);
                    mediaFolderPickerRef.current?.click();
                  }}
                >
                  {t(locale, "dropSlidesBrowseFolder")}
                </button>
                <button type="button" className="rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5 font-medium text-slate-100 hover:border-cyan-400"
                  onClick={() => openYouTubeDialog()}>
                  {t(locale, "addYouTube")}
                </button>
              </div>
              <p className="mt-2 text-slate-400">{t(locale, "dropSlidesHelp")}</p>
              <p className="mt-1 text-slate-500">{t(locale, "dropSlidesHint")}</p>
            </div>
            <div className="mb-3 rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-400">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>{t(locale, "slideSelectionHelp")}</p>
                {activeShow.slides.length > 0 && (
                  <button
                    type="button"
                    className="rounded border border-slate-600 px-2 py-1 text-slate-200 hover:border-amber-400 hover:text-amber-100 disabled:opacity-50"
                    disabled={bulkSlidesBusy}
                    onClick={() => void removeAllSlides()}
                    title={t(locale, "removeFromShowHint")}
                  >
                    {t(locale, "removeAll")}
                  </button>
                )}
              </div>
              {selectedSlideIds.length > 0 ? (
                <div className="mt-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-200">
                    <span>
                      {selectedSlideIds.length === 1
                        ? t(locale, "slideSelectedOne")
                        : t(locale, "slideSelectedMany", { n: selectedSlideIds.length })}
                      {t(locale, "slideSelectedMove")}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="rounded border border-amber-700/80 px-2 py-1 text-amber-100 hover:border-amber-400 hover:bg-amber-950/30 disabled:opacity-50"
                        disabled={bulkSlidesBusy}
                        onClick={() => void removeSelectedSlides()}
                        title={t(locale, "removeFromShowHint")}
                      >
                        {t(locale, "removeSelected")}
                      </button>
                      <button
                        type="button"
                        className="rounded border border-slate-600 px-2 py-1 hover:border-cyan-400 hover:text-cyan-200"
                        disabled={bulkSlidesBusy}
                        onClick={() => {
                          setSelectedSlideIds([]);
                          setSelectionAnchorId(null);
                          setBulkCaptionValue("");
                        }}
                      >
                        {t(locale, "clearSelection")}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={bulkCaptionValue}
                      onChange={(event) => setBulkCaptionValue(event.target.value)}
                      placeholder={t(locale, "bulkCaptionPlaceholder")}
                      className="min-w-[200px] flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-500"
                      disabled={bulkSlidesBusy}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void applyCaptionToSelected();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="rounded border border-slate-600 px-2 py-1.5 text-slate-100 hover:border-cyan-400 hover:text-cyan-100 disabled:opacity-50"
                      disabled={bulkSlidesBusy}
                      onClick={() => void applyCaptionToSelected()}
                    >
                      {t(locale, "bulkCaptionApply")}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
            <div
              className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
              onDragOver={(event) => {
                if (!hasFilePayload(event)) return;
                event.preventDefault();
                setSlideFileDropActive(true);
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setSlideFileDropActive(false);
              }}
              onDrop={(event) => void handleSlidesAppendDrop(event)}
            >
              <input
                ref={mediaPickerRef}
                type="file"
                multiple
                accept="image/*,video/*,.jpg,.jpeg,.png,.gif,.webp,.heic,.heif,.tif,.tiff,.bmp,.avif,.mp4,.mov,.m4v,.webm,.mkv"
                className="hidden"
                onChange={(event) => void onPickMediaFiles(event)}
              />
              <input
                ref={mediaFolderPickerRef}
                type="file"
                multiple
                // Folder import (Chromium/Electron). Not a standard React prop.
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                className="hidden"
                onChange={(event) => void onPickMediaFiles(event)}
              />

              {activeShow.slides.length === 0 && (
                <>
                  <article className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-3">
                    <button
                      type="button"
                      className="flex h-full min-h-[150px] w-full items-center justify-center rounded-lg border border-slate-700 text-center text-sm text-slate-300 hover:bg-slate-900"
                      onClick={() => mediaPickerRef.current?.click()}
                    >
                      {t(locale, "addImageVideo")}
                    </button>
                  </article>

                  <article className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-3">
                    <button
                      type="button"
                      className={`flex h-full min-h-[150px] w-full items-center justify-center rounded-lg border text-center text-sm ${
                        slideCreatorMode === "TEXT"
                          ? "border-cyan-400 bg-cyan-500/10 text-cyan-200"
                          : "border-slate-700 text-slate-300 hover:bg-slate-900"
                      }`}
                      onClick={() => {
                        setSlideCreateTarget(null);
                        setSlideCreatorMode((current) => (current === "TEXT" ? null : "TEXT"));
                      }}
                    >
                      {t(locale, "addTextSlide")}
                    </button>
                  </article>

                  <article className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-3">
                    <button
                      type="button"
                      className={`flex h-full min-h-[150px] w-full items-center justify-center rounded-lg border text-center text-sm ${
                        slideCreatorMode === "REDIRECT"
                          ? "border-cyan-400 bg-cyan-500/10 text-cyan-200"
                          : "border-slate-700 text-slate-300 hover:bg-slate-900"
                      }`}
                      onClick={() => {
                        setSlideCreateTarget(null);
                        setSlideCreatorMode((current) => (current === "REDIRECT" ? null : "REDIRECT"));
                      }}
                    >
                      {t(locale, "addRedirectSlide")}
                    </button>
                  </article>
                </>
              )}

              {activeShow.slides.map((slide) => {
                const subtitle = resolveSlideSubtitle(slide);
                const subtitleMode = getSubtitleMode(slide);
                const label = subtitle || formatMediaLabel(slide.originalFileName || slide.asset?.originalFilename) || (slide.youtubeId ? "YouTube" : "Video");
                const thumb = slide.type === "VIDEO" ? slide.posterUrl
                  : (slide.cropApplied ? slide.asset?.local4kUrl : null) || slide.asset?.thumb240Url || slide.asset?.webFhdUrl || slide.asset?.local4kUrl || slide.asset?.originalUrl;
                const isEditingTitle = editingSlideTitleId === slide.id;
                const fileTarget = slideFileDropTarget?.slideId === slide.id ? slideFileDropTarget.side : null;
                const isSelected = selectedSlideIds.includes(slide.id);
                const isDraggingBlock =
                  Boolean(dragSlideId) &&
                  (dragSlideId === slide.id ||
                    (selectedSlideIds.includes(dragSlideId || "") && isSelected));
                const dropSideHere =
                  dropSlideId === slide.id ? dropSlideSide : null;
                const duplicateKey = slideDuplicateKey(slide);
                const isDuplicate = Boolean(
                  duplicateKey &&
                    activeShow.slides.some(
                      (item) => item.id !== slide.id && slideDuplicateKey(item) === duplicateKey
                    )
                );
                const needsCrop =
                  slide.type === "IMAGE" &&
                  Boolean(slide.asset?.originalUrl) &&
                  (letterboxBySlideId[slide.id] ?? !slide.cropApplied);

                return (
                  <article
                    key={slide.id}
                    draggable={!isEditingTitle}
                    onClick={(event) => {
                      if (event.metaKey || event.ctrlKey) {
                        event.preventDefault();
                        toggleSlideSelection(slide.id, true);
                        return;
                      }
                      if (event.shiftKey) {
                        event.preventDefault();
                        selectSlideRange(slide.id);
                        return;
                      }

                      if (slide.type === "TEXT" || slide.type === "REDIRECT") {
                        setSelectedSlideIds([]);
                        setSelectionAnchorId(slide.id);
                        if (slide.type === "TEXT") startEditTextSlide(slide);
                        else startEditRedirectSlide(slide);
                      } else {
                        toggleSlideSelection(slide.id, false);
                        focusEditorPreview(slide.id);
                      }
                    }}
                    onDragStart={(event) => {
                      const movingIds =
                        selectedSlideIds.includes(slide.id) && selectedSlideIds.length > 1
                          ? selectedSlideIds.filter((id) =>
                              activeShow.slides.some((item) => item.id === id)
                            )
                          : [slide.id];
                      event.dataTransfer.setData("text/slide-id", slide.id);
                      event.dataTransfer.setData("text/plain", slide.id);
                      event.dataTransfer.setData(
                        "application/x-slideshow-slide-ids",
                        JSON.stringify(movingIds)
                      );
                      event.dataTransfer.effectAllowed = "move";
                      setDragSlideId(slide.id);
                    }}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = "move";
                      const draggingSlide =
                        Boolean(dragSlideId) ||
                        event.dataTransfer.types.includes("text/slide-id") ||
                        event.dataTransfer.types.includes("application/x-slideshow-slide-ids");
                      if (draggingSlide) {
                        const side = computeDropSide(event);
                        setDropSlideId(slide.id);
                        setDropSlideSide(side);
                      } else if (hasFilePayload(event)) {
                        setSlideFileDropTarget({
                          slideId: slide.id,
                          side: computeDropSide(event)
                        });
                      }
                    }}
                    onDragLeave={() => {
                      if (dropSlideId === slide.id) {
                        setDropSlideId(null);
                        setDropSlideSide(null);
                      }
                      if (slideFileDropTarget?.slideId === slide.id) setSlideFileDropTarget(null);
                    }}
                    onDragEnd={() => {
                      clearSlideDragState();
                      setSlideFileDropTarget(null);
                    }}
                    onDrop={(event) => void handleSlideItemDrop(event, slide.id)}
                    className={`group relative rounded-xl border bg-slate-950 ${
                      isSelected
                        ? "border-amber-400 ring-2 ring-amber-500/30"
                        : dropSlideId === slide.id
                          ? "border-cyan-400 ring-2 ring-cyan-500/30"
                          : "border-slate-800"
                    } ${isDraggingBlock ? "opacity-50" : ""}`}
                  >
                    {activeShow.slides.length > 0 && (
                      <>
                        <div className="absolute -left-3 top-1/2 z-30 -translate-y-1/2">
                          <button
                            type="button"
                            className="rounded-full border border-slate-600 bg-black/80 px-2 py-0.5 text-xs text-slate-100 hover:border-cyan-400"
                            onClick={(event) => {
                              event.stopPropagation();
                              slideInsertMenuButton.current = event.currentTarget;
                              const target = { slideId: slide.id, side: "before" as const };
                              setSlideInsertMenuTarget((current) =>
                                current?.slideId === target.slideId && current.side === target.side ? null : target
                              );
                            }}
                            title={t(locale, "insertBeforeSlide")}
                            aria-expanded={slideInsertMenuTarget?.slideId === slide.id && slideInsertMenuTarget.side === "before"}
                          >
                            +
                          </button>
                          {slideInsertMenuTarget?.slideId === slide.id && slideInsertMenuTarget.side === "before" && (
                            <div className="absolute left-0 top-full mt-1 w-32 rounded border border-slate-700 bg-slate-900 p-1 shadow-lg">
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); startInsertMediaAt({ slideId: slide.id, side: "before" }); }}>
                                Bild/Video
                              </button>
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); openYouTubeDialog({ target: { slideId: slide.id, side: "before" } }); }}>
                                YouTube
                              </button>
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); startInsertTextAt({ slideId: slide.id, side: "before" }); }}>
                                Text
                              </button>
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); startInsertRedirectAt({ slideId: slide.id, side: "before" }); }}>
                                Redirect
                              </button>
                              <button type="button" className="mt-1 block w-full rounded px-2 py-1 text-left text-xs text-slate-300 hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); cancelSlideInsert(); }}>
                                {t(locale, "cancel")}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="absolute -right-3 top-1/2 z-30 -translate-y-1/2">
                          <button
                            type="button"
                            className="rounded-full border border-slate-600 bg-black/80 px-2 py-0.5 text-xs text-slate-100 hover:border-cyan-400"
                            onClick={(event) => {
                              event.stopPropagation();
                              slideInsertMenuButton.current = event.currentTarget;
                              const target = { slideId: slide.id, side: "after" as const };
                              setSlideInsertMenuTarget((current) =>
                                current?.slideId === target.slideId && current.side === target.side ? null : target
                              );
                            }}
                            title={t(locale, "insertAfterSlide")}
                            aria-expanded={slideInsertMenuTarget?.slideId === slide.id && slideInsertMenuTarget.side === "after"}
                          >
                            +
                          </button>
                          {slideInsertMenuTarget?.slideId === slide.id && slideInsertMenuTarget.side === "after" && (
                            <div className="absolute right-0 top-full mt-1 w-32 rounded border border-slate-700 bg-slate-900 p-1 shadow-lg">
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); startInsertMediaAt({ slideId: slide.id, side: "after" }); }}>
                                Bild/Video
                              </button>
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); openYouTubeDialog({ target: { slideId: slide.id, side: "after" } }); }}>
                                YouTube
                              </button>
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); startInsertTextAt({ slideId: slide.id, side: "after" }); }}>
                                Text
                              </button>
                              <button type="button" className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); startInsertRedirectAt({ slideId: slide.id, side: "after" }); }}>
                                Redirect
                              </button>
                              <button type="button" className="mt-1 block w-full rounded px-2 py-1 text-left text-xs text-slate-300 hover:bg-slate-800" onClick={(event) => { event.stopPropagation(); cancelSlideInsert(); }}>
                                {t(locale, "cancel")}
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {(fileTarget === "before" || dropSideHere === "before") && (
                      <div className="pointer-events-none absolute inset-y-0 left-0 z-30 w-1.5 bg-cyan-400" />
                    )}
                    {(fileTarget === "after" || dropSideHere === "after") && (
                      <div className="pointer-events-none absolute inset-y-0 right-0 z-30 w-1.5 bg-cyan-400" />
                    )}
                    {isSelected && (
                      <div className="pointer-events-none absolute left-2 top-2 z-20 rounded-full border border-amber-400 bg-black/70 px-2 py-0.5 text-[10px] uppercase tracking-wide text-amber-200">
                        {t(locale, "selectedBadge")}
                      </div>
                    )}
                    <div className="absolute right-1.5 top-1.5 z-20 flex items-center gap-1">
                      {slide.youtubeId && (
                        <button type="button" className="grid h-6 w-6 place-items-center rounded-full border border-slate-500 bg-black/80 text-white hover:border-cyan-400"
                          aria-label={t(locale, "editYouTube")} title={t(locale, "editYouTube")}
                          onClick={(event) => { event.stopPropagation(); openYouTubeDialog({ slide }); }}>
                          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current stroke-2" aria-hidden="true">
                            <path strokeLinecap="round" d="m10 13 4-4m-5 7-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m3 0 1-1a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0" />
                          </svg>
                        </button>
                      )}
                      {slide.type === "VIDEO" && (
                        <button type="button" className="grid h-6 w-6 place-items-center rounded-full border border-slate-500 bg-black/80 text-white hover:border-cyan-400"
                          aria-label={t(locale, "videoPoster")} title={t(locale, "videoPoster")}
                          onClick={(event) => { event.stopPropagation(); setPosterSlide(slide); }}>
                          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current stroke-2" aria-hidden="true">
                            <rect x="3" y="4" width="18" height="16" rx="2" />
                            <path d="m3 17 6-6 4 4 3-3 5 5" />
                            <circle cx="15" cy="8" r="1" />
                          </svg>
                        </button>
                      )}
                      {slide.type === "IMAGE" && slide.asset?.originalUrl && (
                        <button
                          type="button"
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation();
                            setCropSlide(slide);
                          }}
                          className={`grid h-5 w-5 place-items-center rounded-full border bg-black/70 ${
                            needsCrop
                              ? "border-red-500 text-red-400 hover:border-red-400 hover:text-red-300"
                              : "border-slate-700 text-slate-200 hover:border-cyan-400 hover:text-cyan-200"
                          }`}
                          title={
                            needsCrop
                              ? t(locale, "cropBordersDetected")
                              : t(locale, "cropTo169")
                          }
                          aria-label={t(locale, "cropAria")}
                        >
                          <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M6 2v4H2" />
                            <path d="M2 6h14a2 2 0 0 1 2 2v14" />
                            <path d="M18 22v-4h4" />
                            <path d="M22 18H8a2 2 0 0 1-2-2V2" />
                          </svg>
                        </button>
                      )}
                      <button
                        type="button"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void removeSlide(slide.id);
                        }}
                        className={`grid h-6 w-6 place-items-center rounded-full border bg-black/80 text-sm font-semibold leading-none ${
                          isDuplicate
                            ? "border-red-500 text-red-400 hover:border-red-400 hover:text-red-300"
                            : "border-slate-500 text-white hover:border-red-400 hover:text-red-200"
                        }`}
                        title={isDuplicate ? t(locale, "removeDuplicateSlide") : t(locale, "removeSlide")}
                        aria-label={t(locale, "removeSlide")}
                      >
                        ×
                      </button>
                    </div>

                    <div className="aspect-video w-full overflow-hidden rounded-t-xl bg-black">
                      {slide.type === "TEXT" ? (
                        <div className="flex h-full items-center justify-center p-3 text-center text-xs text-slate-200">
                          <span className="max-h-full overflow-hidden break-words">
                            {(slide.textContent || t(locale, "emptyTextSlide")).trim()}
                          </span>
                        </div>
                      ) : slide.type === "REDIRECT" ? (
                        <div className="flex h-full items-center justify-center p-3 text-center text-xs text-slate-200">
                          <span className="max-h-full overflow-hidden break-all">
                            {slide.redirectUrl?.trim() || t(locale, "redirectNoUrl")}
                          </span>
                        </div>
                      ) : thumb ? (
                        <img
                          src={thumb}
                          alt={label}
                          className="h-full w-full object-contain"
                          onLoad={(event) => {
                            if (slide.type !== "IMAGE") return;
                            markThumbLetterbox(slide.id, event.currentTarget);
                          }}
                        />
                      ) : (
                        <div className="grid h-full place-items-center text-sm text-slate-400">{slide.youtubeId ? "YouTube" : "Video"}</div>
                      )}
                    </div>

                    {slide.type !== "TEXT" && (
                      <div className="space-y-2 p-2">
                        {isEditingTitle ? (
                          <Input
                            autoFocus
                            value={editingSlideTitleValue}
                            onChange={(event) => setEditingSlideTitleValue(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                event.currentTarget.blur();
                              }
                              if (event.key === "Escape") {
                                event.preventDefault();
                                cancelInlineTitleEdit();
                              }
                            }}
                            aria-label={t(locale, "subtitleCustom")}
                            onClick={(event) => event.stopPropagation()}
                            onBlur={() => void saveInlineTitleEdit(slide.id)}
                            className="h-8 border-slate-700 bg-slate-900 text-xs"
                          />
                        ) : (
                          <button
                            type="button"
                            className="block w-full truncate text-left text-xs text-slate-200 hover:text-white"
                            onClick={(event) => {
                              event.stopPropagation();
                              startInlineTitleEdit(slide);
                            }}
                            title={t(locale, "renameTitle")}
                          >
                            {label}
                          </button>
                        )}
                        {!isEditingTitle && (slide.type === "IMAGE" || slide.type === "VIDEO") && (
                          <select
                            value={subtitleMode}
                            aria-label={t(locale, "subtitleSource")}
                            title={subtitleMode === "EXIF" && !subtitle ? t(locale, "subtitleNoMetadata") : undefined}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => void changeSubtitleMode(slide, event.target.value as SubtitleMode)}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-xs text-slate-200"
                          >
                            <option value="CUSTOM">{t(locale, "subtitleCustom")}</option>
                            <option value="NONE">{t(locale, "subtitleNone")}</option>
                            <option value="FILENAME" disabled={Boolean(slide.youtubeId)}>{t(locale, "subtitleFilename")}</option>
                            <option value="EXIF" disabled={Boolean(slide.youtubeId)}>{t(locale, "subtitleExif")}</option>
                          </select>
                        )}
                        {subtitleMode === "EXIF" && !subtitle && (
                          <p className="text-xs text-slate-400">{t(locale, "subtitleNoMetadata")}</p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            {activeShow.slides.length === 0 && <p className="mt-2 text-sm text-slate-400">Keine Slides vorhanden.</p>}
              </>
            )}

            {mediaTab === "audio" && (
              <>
              <div
                className={`mb-3 rounded-lg border border-dashed px-3 py-2 text-xs ${
                  trackFileDropActive ? "border-cyan-400 bg-cyan-500/10 text-cyan-200" : "border-slate-700 text-slate-400"
                }`}
                onDragEnter={(event) => {
                  if (!hasFilePayload(event)) return;
                  event.preventDefault();
                  setTrackFileDropActive(true);
                }}
                onDragOver={(event) => {
                  if (!hasFilePayload(event)) return;
                  event.preventDefault();
                  setTrackFileDropActive(true);
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                  setTrackFileDropActive(false);
                }}
                onDrop={(event) => void handleTracksAppendDrop(event)}
              >
                {t(locale, "dropAudioHelp")}
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {activeShow.tracks.map((track, index) => (
                  <div
                    key={track.id}
                    draggable
                    onDragStart={() => setDragTrackId(track.id)}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (dragTrackId) {
                        setDropTrackId(track.id);
                      } else if (hasFilePayload(event)) {
                        setTrackFileDropTarget({
                          trackId: track.id,
                          side: computeDropSide(event)
                        });
                      }
                    }}
                    onDragLeave={() => {
                      if (dropTrackId === track.id) setDropTrackId(null);
                      if (trackFileDropTarget?.trackId === track.id) setTrackFileDropTarget(null);
                    }}
                    onDragEnd={() => {
                      setDragTrackId(null);
                      setDropTrackId(null);
                      setTrackFileDropTarget(null);
                    }}
                    onDrop={(event) => void handleTrackItemDrop(event, track.id)}
                    className={`relative overflow-hidden rounded-xl border bg-slate-950 p-2 text-sm ${
                      dropTrackId === track.id ? "border-cyan-400 bg-cyan-500/10" : "border-slate-800"
                    } ${dragTrackId === track.id ? "opacity-50 ring-1 ring-cyan-500" : ""}`}
                  >
                    {trackFileDropTarget?.trackId === track.id && trackFileDropTarget.side === "before" && (
                      <div className="pointer-events-none absolute inset-y-0 left-0 z-30 w-1.5 bg-cyan-400" />
                    )}
                    {trackFileDropTarget?.trackId === track.id && trackFileDropTarget.side === "after" && (
                      <div className="pointer-events-none absolute inset-y-0 right-0 z-30 w-1.5 bg-cyan-400" />
                    )}
                    <button
                      type="button"
                      onClick={() => void removeTrack(track.id)}
                      className="absolute right-2 top-2 z-20 rounded-full border border-slate-700 bg-black/70 px-2 py-0.5 text-xs text-white"
                      title={t(locale, "removeAudio")}
                    >
                      X
                    </button>

                    <div className="mb-2 aspect-square w-full overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
                      <img
                        src={track.asset.coverThumbUrl || track.asset.coverUrl || "/uploads/audio-default.svg"}
                        alt={formatMediaLabel(track.title || track.asset.originalFilename)}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="truncate text-sm">
                        #{index + 1} {track.title || formatMediaLabel(track.asset.originalFilename)}
                      </div>
                      <div className="truncate text-xs text-slate-400">
                        {track.artist || t(locale, "unknownArtist")}
                      </div>
                    </div>
                  </div>
                ))}
                {activeShow.tracks.length === 0 && <p className="text-sm text-slate-400">Noch keine Musik vorhanden. Nutze Upload mit Ziel „Audio als Musik“.</p>}
              </div>
              </>
            )}
          </div>
        </section>
      )}

      {showCreateOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowCreateOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="mb-2 text-sm font-medium">{t(locale, "createShow")}</p>
            <form className="space-y-2" onSubmit={createShow}>
              <Input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder={t(locale, "title")} className="border-slate-700 bg-slate-950" />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowCreateOpen(false)}>{t(locale, "close")}</Button>
                <Button type="submit" disabled={saving}>{saving ? t(locale, "creating") : t(locale, "create")}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {defaultsDialogOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setDefaultsDialogOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="mb-2 text-sm font-medium">{t(locale, "defaultsTitle")}</p>
            <div className="grid gap-2 text-sm">
              <label className="grid gap-1">
                <span>{t(locale, "language")}</span>
                <select
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  value={locale}
                  onChange={(event) => setLocale(normalizeLocale(event.target.value))}
                >
                  <option value="en">{t(locale, "languageEn")}</option>
                  <option value="de">{t(locale, "languageDe")}</option>
                </select>
                <p className="text-[11px] text-slate-500 md:col-span-2">{t(locale, "languageHelp")}</p>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={showDefaults.seoIndex}
                  onChange={(event) => setShowDefaults((current) => ({ ...current, seoIndex: event.target.checked }))}
                />
                <span>
                  {t(locale, "seoIndex")}
                  <span className="mt-0.5 block text-xs text-slate-500">{t(locale, "seoIndexHelp")}</span>
                </span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showDefaults.subtitlesEnabled}
                  onChange={(event) => setShowDefaults((current) => ({ ...current, subtitlesEnabled: event.target.checked }))}
                />
                {t(locale, "subtitles")}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showDefaults.downloadsEnabled}
                  onChange={(event) => setShowDefaults((current) => ({ ...current, downloadsEnabled: event.target.checked }))}
                />
                {t(locale, "downloads")}
              </label>
              <label className="grid gap-1">
                <span>{t(locale, "autosort")}</span>
                <select
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  value={showDefaults.autosortMode}
                  onChange={(event) =>
                    setShowDefaults((current) => ({ ...current, autosortMode: event.target.value === "DATE" ? "DATE" : "NAME" }))
                  }
                >
                  <option value="NAME">{t(locale, "autosortName")}</option>
                  <option value="DATE">{t(locale, "autosortDate")}</option>
                </select>
              </label>
            </div>
            <div className="mt-3 flex justify-end">
              <Button variant="outline" onClick={() => setDefaultsDialogOpen(false)}>{t(locale, "close")}</Button>
            </div>
          </div>
        </div>
      )}

      {shareData && sharePanelOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setSharePanelOpen(false)}
        >
          <div
            className="h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 pb-24 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="mb-2 text-sm font-medium">{t(locale, "sharePanelTitle")}</p>
            <div className="grid gap-3">
              {[
                {
                  key: "public",
                  label: t(locale, "sharePublicUrl"),
                  help: t(locale, "sharePublicUrlHelp"),
                  value: shareData.publicUrl,
                  multiline: false
                },
                {
                  key: "embed",
                  label: t(locale, "shareEmbedUrl"),
                  help: t(locale, "shareEmbedUrlHelp"),
                  value: shareData.embedUrl,
                  multiline: false
                },
                {
                  key: "hero",
                  label: t(locale, "shareHeroUrl"),
                  help: t(locale, "shareHeroUrlHelp"),
                  value: shareData.heroUrl,
                  multiline: false
                },
                ...(shareData.appEmbedUrl
                  ? [
                      {
                        key: "app-embed",
                        label: t(locale, "shareAppEmbedUrl"),
                        help: t(locale, "shareAppEmbedUrlHelp"),
                        value: shareData.appEmbedUrl,
                        multiline: false
                      }
                    ]
                  : []),
                {
                  key: "shortcode",
                  label: t(locale, "shareShortcode"),
                  help: t(locale, "shareShortcodeHelp"),
                  value: shareData.wordpressShortcode,
                  multiline: false
                },
                {
                  key: "iframe",
                  label: t(locale, "shareIframe"),
                  help: t(locale, "shareIframeHelp"),
                  value: shareData.iframe,
                  multiline: true
                },
                {
                  key: "hero-iframe",
                  label: t(locale, "shareHeroIframe"),
                  help: t(locale, "shareHeroIframeHelp"),
                  value: shareData.heroIframe,
                  multiline: true
                }
              ].map((item) => (
                <div key={item.key} className="grid gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-medium text-slate-200">{item.label}</p>
                  </div>
                  <p className="text-xs text-slate-400">{item.help}</p>
                  <div className="grid grid-cols-[1fr,auto] gap-2">
                    {item.multiline ? (
                      <textarea
                        readOnly
                        value={item.value}
                        className="min-h-20 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      />
                    ) : (
                      <Input readOnly value={item.value} className="border-slate-700 bg-slate-950" />
                    )}
                    <Button type="button" variant="outline" onClick={() => void copyText(item.value)}>
                      {t(locale, "copy")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <Button variant="outline" onClick={() => setSharePanelOpen(false)}>{t(locale, "close")}</Button>
            </div>
          </div>
        </div>
      )}

      {activeShow && showSettingsOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
          onClick={() => requestCloseShowSettings()}
        >
          <div
            ref={settingsDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="show-settings-title"
            style={{ transform: "translate(" + settingsOffset.x + "px, " + settingsOffset.y + "px)" }}
            className="relative flex h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              className="z-10 flex select-none items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2 sm:cursor-move"
              onPointerDown={startDraggingSettings}
              onPointerMove={moveSettingsDialog}
              onLostPointerCapture={() => { settingsDrag.current = null; }}
            >
              <p id="show-settings-title" className="text-sm font-medium">{t(locale, "showSettings")}</p>
              <button
                type="button"
                className="rounded-md border border-slate-700 px-2 py-1 text-sm leading-none text-slate-200 hover:bg-slate-800"
                aria-label={t(locale, "close")}
                title={t(locale, "close")}
                onClick={() => requestCloseShowSettings()}
              >
                ×
              </button>
            </div>
            <div className="z-10 flex gap-1 overflow-x-auto border-b border-slate-800 bg-slate-900 px-3 py-2">
              {(
                [
                  ["general", "settingsTabGeneral"],
                  ["player", "settingsTabPlayer"],
                  ["access", "settingsTabAccess"],
                  ["brand", "settingsTabBrand"],
                  ["analytics", "settingsTabAnalytics"],
                  ["publish", "settingsTabPublish"]
                ] as const
              ).map(([id, labelKey]) => (
                <button
                  key={id}
                  type="button"
                  className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    settingsTab === id
                      ? "bg-slate-100 text-slate-900"
                      : "text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                  }`}
                  onClick={() => setSettingsTab(id)}
                >
                  {t(locale, labelKey)}
                </button>
              ))}
            </div>
            <fieldset disabled={settingsSaving || subtitlePresetBusy} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-3">
            {settingsTab === "general" && (
            <div className="grid gap-2 rounded border border-slate-800 p-3">
              <Input value={showEditTitle} onChange={(event) => setShowEditTitle(event.target.value)} placeholder={t(locale, "showName")} className="border-slate-700 bg-slate-950" />
              <Input value={showEditSlug} onChange={(event) => setShowEditSlug(event.target.value)} placeholder={t(locale, "slug")} className="border-slate-700 bg-slate-950" />
              <textarea
                value={settingsDescription}
                onChange={(event) => setSettingsDescription(event.target.value)}
                placeholder={t(locale, "showDescription")}
                className="min-h-20 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <Input
                value={settingsSeoTitle}
                onChange={(event) => setSettingsSeoTitle(event.target.value)}
                placeholder={t(locale, "seoTitle")}
                className="border-slate-700 bg-slate-950"
              />
              <textarea
                value={settingsSeoDescription}
                onChange={(event) => setSettingsSeoDescription(event.target.value)}
                placeholder={t(locale, "seoDescription")}
                className="min-h-16 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <label className="grid gap-1 text-xs text-slate-400">
                <span>{t(locale, "ogImagePick")}</span>
                <select
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  value={settingsOgSlideId}
                  onChange={(event) => setSettingsOgSlideId(event.target.value)}
                >
                  <option value="">{t(locale, "ogImageKeep")}</option>
                  {activeShow.slides
                    .filter((slide) => slide.type === "IMAGE" && slide.asset)
                    .map((slide) => (
                      <option key={slide.id} value={slide.id}>
                        {slide.customSubtitle?.trim() ||
                          slide.originalFileName ||
                          slide.asset?.originalFilename ||
                          slide.id}
                      </option>
                    ))}
                </select>
                {activeShow.ogImageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeShow.ogImageUrl}
                    alt=""
                    className="mt-1 max-h-24 max-w-full rounded border border-slate-700 object-contain"
                  />
                )}
              </label>
            </div>
            )}

            {settingsTab === "player" && (
            <>
            <div className="grid gap-2 rounded border border-slate-800 p-3 md:grid-cols-[160px,180px,1fr]">
              <label className="grid gap-1 self-start text-xs text-slate-400">
                <span>{t(locale, "playbackDuration")}</span>
                <Input
                  type="number"
                  min={1000}
                  step={100}
                  value={playbackMs}
                  onChange={(event) => setPlaybackMs(Number(event.target.value) || 5000)}
                  aria-describedby="playback-duration-help"
                  className="border-slate-700 bg-slate-950"
                />
              </label>
              <label className="grid gap-1 self-start text-xs text-slate-400">
                <span>{t(locale, "slideTransition")}</span>
                <select className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" value={blendMode} onChange={(event) => setBlendMode(event.target.value === "SOFT" ? "SOFT" : "HARD")}>
                  <option value="HARD">{t(locale, "hardCut")}</option>
                  <option value="SOFT">{t(locale, "softCrossfade")}</option>
                </select>
              </label>
              <p id="playback-duration-help" className="self-center text-xs text-slate-300">{t(locale, "playbackDurationHint")}</p>
              <label className="grid gap-1 text-xs text-slate-400 md:col-span-3">
                <span>{t(locale, "subtitlePreset")}</span>
                <select
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 md:max-w-sm"
                  value={subtitleDraft?.selection ?? "custom"}
                  onChange={(event) => {
                    if (subtitleDraft) persistSubtitleDraft({
                      ...subtitleDraft,
                      selection: event.target.value,
                      versions: { ...subtitleDraft.versions, [subtitleDraft.selection]: subtitleCss }
                    });
                  }}
                >
                  {SUBTITLE_PRESETS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  <option value="custom">{t(locale, "subtitlePresetCustom")}</option>
                  {ownSubtitlePresets.length > 0 && (
                    <optgroup label={t(locale, "subtitleSavedPresets")}>
                      {ownSubtitlePresets.map((preset) => (
                        <option key={preset.id} value={preset.id}>{preset.name}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <span>{t(locale, "subtitlePresetHelp")}</span>
              </label>
              <label className="grid gap-1 text-xs text-slate-400 md:col-span-3">
                <span>CSS · .sp-subtitle</span>
                <textarea
                  value={subtitleCss}
                  onChange={(event) => {
                    if (subtitleDraft) persistSubtitleDraft({
                      ...subtitleDraft,
                      versions: { ...subtitleDraft.versions, [subtitleDraft.selection]: event.target.value }
                    });
                  }}
                  placeholder={t(locale, "subtitleCssPlaceholder")}
                  className="min-h-44 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
                />
              </label>
              <div className="grid items-end gap-2 md:col-span-3 sm:grid-cols-[minmax(0,1fr),auto]">
                <label className="grid gap-1 text-xs text-slate-400">
                  {t(locale, "subtitlePresetName")}
                  <Input
                    value={subtitlePresetName}
                    maxLength={80}
                    onChange={(event) => setSubtitlePresetName(event.target.value)}
                    className="border-slate-700 bg-slate-950 text-slate-100"
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void saveNamedSubtitlePreset()}
                  disabled={!subtitlePresetName.trim() || !subtitleCss.trim()}
                >
                  {t(locale, "subtitleSavePreset")}
                </Button>
                {ownSubtitlePresets.some(({ id }) => id === subtitleDraft?.selection) && (
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-self-start text-red-300 sm:col-span-2"
                    onClick={() => void deleteSelectedSubtitlePreset()}
                  >
                    {t(locale, "subtitleDeletePreset")}
                  </Button>
                )}
                {subtitleStorageMessage && <p role="status" className="text-xs text-slate-300 sm:col-span-2">{subtitleStorageMessage}</p>}
              </div>
              <div className="relative min-h-24 overflow-hidden rounded border border-slate-700 bg-slate-700 [container-type:inline-size] md:col-span-3">
                {settingsSubtitlesEnabled && !subtitlePreviewStyle.hidden && (
                  <div
                    className="sp-subtitle absolute leading-tight"
                    style={subtitleStyleToReactStyle(subtitlePreviewStyle)}
                  >
                    {t(locale, "subtitlePreview")}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 grid gap-2 rounded border border-slate-800 p-3 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settingsSubtitlesEnabled}
                  onChange={(event) => setSettingsSubtitlesEnabled(event.target.checked)}
                />
                {t(locale, "subtitlesDefault")}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settingsMutedByDefault}
                  onChange={(event) => setSettingsMutedByDefault(event.target.checked)}
                  disabled={!settingsAudioEnabled}
                />
                {t(locale, "mutedDefault")}
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={settingsBlurEdges}
                  onChange={(event) => setSettingsBlurEdges(event.target.checked)}
                />
                <span>
                  {t(locale, "blurEdges")}
                  <span className="mt-0.5 block text-xs text-slate-500">{t(locale, "blurEdgesHelp")}</span>
                </span>
              </label>
              <div className="border-t border-slate-800 pt-3">
                <p className="mb-2 text-sm font-medium">{t(locale, "shareSection")}</p>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={settingsShareEnabled}
                    onChange={(event) => setSettingsShareEnabled(event.target.checked)}
                  />
                  <span>
                    {t(locale, "shareEnable")}
                    <span className="mt-0.5 block text-xs text-slate-500">{t(locale, "shareEnableHelp")}</span>
                  </span>
                </label>
              </div>
              <div className="border-t border-slate-800 pt-3">
                <p className="mb-2 text-sm font-medium">{t(locale, "audioSection")}</p>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={settingsAudioEnabled}
                    onChange={(event) => {
                      const on = event.target.checked;
                      setSettingsAudioEnabled(on);
                      if (!on) setSettingsMutedByDefault(true);
                    }}
                  />
                  <span>
                    {t(locale, "audioEnable")}
                    <span className="mt-0.5 block text-xs text-slate-500">{t(locale, "audioEnableHelp")}</span>
                  </span>
                </label>
                {settingsAudioEnabled && (
                  <p className="mt-2 rounded border border-amber-800/60 bg-amber-950/40 px-2 py-1.5 text-xs text-amber-100">
                    {t(locale, "audioEnableNotice")}{" "}
                    <a
                      href="https://www.dirschl.com/musik"
                      target="_blank"
                      rel="noreferrer"
                      className="underline hover:text-white"
                    >
                      dirschl.com/musik
                    </a>
                  </p>
                )}
              </div>
              <div className="mt-2 grid gap-2 rounded border border-slate-800 p-2">
                <p className="text-sm font-medium">{t(locale, "watermarkTitle")}</p>
                <p className="text-xs text-slate-500">{t(locale, "watermarkHelp")}</p>
                <Input
                  type="file"
                  accept="image/png,image/webp,image/gif"
                  className="border-slate-700 bg-slate-950 text-xs"
                  onChange={(event) => {
                    setWatermarkFile(event.target.files?.[0] || null);
                    setSettingsClearWatermark(false);
                  }}
                />
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={settingsClearWatermark}
                    onChange={(event) => {
                      setSettingsClearWatermark(event.target.checked);
                      if (event.target.checked) setWatermarkFile(null);
                    }}
                  />
                  {t(locale, "watermarkClear")}
                </label>
                {!settingsClearWatermark && (watermarkPreview || activeShow.watermarkUrl) && (
                  <WatermarkPositionPreview
                    logo={watermarkPreview || activeShow.watermarkUrl || ""}
                    background={activeShow.slides.find((slide) => slide.type === "IMAGE" && slide.asset)?.asset?.webFhdUrl}
                    x={settingsWatermarkX}
                    y={settingsWatermarkY}
                    scale={settingsWatermarkScale}
                    opacity={settingsWatermarkOpacity}
                    onMove={(x, y) => {
                      setSettingsWatermarkX(x);
                      setSettingsWatermarkY(y);
                    }}
                  />
                )}
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <label className="grid gap-1">
                    X
                    <Input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      value={settingsWatermarkX}
                      onChange={(event) => setSettingsWatermarkX(Number(event.target.value) || 0)}
                      className="h-8 border-slate-700 bg-slate-950"
                    />
                  </label>
                  <label className="grid gap-1">
                    Y
                    <Input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      value={settingsWatermarkY}
                      onChange={(event) => setSettingsWatermarkY(Number(event.target.value) || 0)}
                      className="h-8 border-slate-700 bg-slate-950"
                    />
                  </label>
                  <label className="grid gap-1">
                    {t(locale, "watermarkScale")}
                    <Input
                      type="number"
                      min={0.05}
                      max={0.6}
                      step={0.01}
                      value={settingsWatermarkScale}
                      onChange={(event) => setSettingsWatermarkScale(Number(event.target.value) || 0.18)}
                      className="h-8 border-slate-700 bg-slate-950"
                    />
                  </label>
                </div>
                <label className="grid gap-1 text-xs">
                  <span>{t(locale, "watermarkTransparency")} · {Math.round((1 - settingsWatermarkOpacity) * 100)} %</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round((1 - settingsWatermarkOpacity) * 100)}
                    onChange={(event) => setSettingsWatermarkOpacity(1 - Number(event.target.value) / 100)}
                  />
                </label>
              </div>
              <div className="mt-1 flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => autoSort("NAME")}>{t(locale, "autosort")} {t(locale, "autosortName")}</Button>
                <Button variant="outline" onClick={() => autoSort("DATE")}>{t(locale, "autosort")} {t(locale, "autosortDate")}</Button>
                <Button variant="outline" onClick={() => void cleanupOrphanMedia()}>
                  {t(locale, "cleanupOrphans")}
                </Button>
              </div>
            </div>
            </>
            )}

            {settingsTab === "access" && (
            <>
            <div className="grid gap-3 rounded border border-slate-800 p-3">
              <p className="text-sm font-medium">{t(locale, "accessSection")}</p>
              <div className="grid gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="accessMode"
                    checked={settingsAccessMode === "public"}
                    onChange={() => {
                      setSettingsAccessMode("public");
                    }}
                  />
                  {t(locale, "accessModePublic")}
                </label>
                {settingsAccessMode === "public" && (
                  <label className="ml-6 flex items-start gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={settingsSeoIndex}
                      onChange={(event) => setSettingsSeoIndex(event.target.checked)}
                    />
                    <span>
                      {t(locale, "seoIndex")}
                      <span className="mt-0.5 block text-xs text-slate-500">{t(locale, "seoIndexHelp")}</span>
                    </span>
                  </label>
                )}
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="accessMode"
                    checked={settingsAccessMode === "token"}
                    onChange={() => setSettingsAccessMode("token")}
                  />
                  {t(locale, "accessModeToken")}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="accessMode"
                    checked={settingsAccessMode === "token_email"}
                    onChange={() => setSettingsAccessMode("token_email")}
                  />
                  {t(locale, "accessModeTokenEmail")}
                </label>
              </div>
              <div className="border-t border-slate-800 pt-3">
                <p className="mb-2 text-sm font-medium">{t(locale, "downloadsSection")}</p>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={settingsDownloadsEnabled}
                    onChange={(event) => setSettingsDownloadsEnabled(event.target.checked)}
                  />
                  {t(locale, "downloadsEnable")}
                </label>
                <p className="mt-2 text-xs text-slate-500">{t(locale, "originalsHint")}</p>
              </div>
            </div>

            {(settingsAccessMode === "token" || settingsAccessMode === "token_email") && (
              <div className="mt-3 grid gap-2 rounded border border-slate-800 p-3 text-xs">
                <p className="text-slate-400">{t(locale, "accessTokenHelp")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-300">{t(locale, "accessToken")}:</span>
                  <div className="grid min-w-[240px] flex-1 grid-cols-[1fr,auto] overflow-hidden rounded border border-slate-700 bg-slate-950">
                    <input
                      value={accessTokenDraft}
                      onChange={(event) => setAccessTokenDraft(event.target.value)}
                      spellCheck={false}
                      className="w-full bg-transparent px-2 py-1 font-mono text-xs text-slate-200 outline-none"
                      aria-label={t(locale, "accessToken")}
                    />
                    <button
                      type="button"
                      className="border-l border-slate-700 px-2 text-slate-200 hover:bg-slate-800"
                      title={t(locale, "copy")}
                      aria-label={t(locale, "copy")}
                      onClick={() => void copyText(accessTokenDraft.trim() || activeShow.accessToken || "")}
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden="true">
                        <rect x="9" y="9" width="11" height="11" rx="2" />
                        <path d="M5 15V5a1 1 0 0 1 1-1h10" />
                      </svg>
                    </button>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={accessTokenSaving}
                    onClick={() => void saveAccessTokenDraft()}
                  >
                    {t(locale, "tokenApply")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void rotateAccessToken()}>
                    {t(locale, "tokenNew")}
                  </Button>
                </div>
                {!publishedFolderByShowId[activeShow.id] && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-300">{t(locale, "tokenLink")}:</span>
                  <div className="grid min-w-[320px] flex-1 grid-cols-[1fr,auto] overflow-hidden rounded border border-slate-700 bg-slate-950">
                    <input
                      readOnly
                      value={`${locationOrigin}/show/${activeShow.slug}${
                        (accessTokenDraft.trim() || activeShow.accessToken)
                          ? `?access=${accessTokenDraft.trim() || activeShow.accessToken}`
                          : ""
                      }`}
                      className="w-full bg-transparent px-2 py-1 text-xs text-slate-200 outline-none"
                    />
                    <button
                      type="button"
                      className="border-l border-slate-700 px-2 text-slate-200 hover:bg-slate-800"
                      aria-label={t(locale, "tokenLink")}
                      title={t(locale, "copy")}
                      onClick={() =>
                        void copyText(
                          `${locationOrigin}/show/${activeShow.slug}${
                            (accessTokenDraft.trim() || activeShow.accessToken)
                              ? `?access=${accessTokenDraft.trim() || activeShow.accessToken}`
                              : ""
                          }`
                        )
                      }
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden="true">
                        <rect x="9" y="9" width="11" height="11" rx="2" />
                        <path d="M5 15V5a1 1 0 0 1 1-1h10" />
                      </svg>
                    </button>
                  </div>
                </div>
                )}
              </div>
            )}
            </>
            )}

            {settingsTab === "brand" && (
            <div className="grid gap-2 rounded border border-slate-800 p-3">
              <p className="text-sm font-medium">{t(locale, "brandTitle")}</p>
              <p className="text-xs text-slate-400">{t(locale, "brandHelp")}</p>
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={
                    settingsClearBrandLogo || !activeShow.brandLogoUrl
                      ? DEFAULT_BRAND_LOGO_URL
                      : activeShow.brandLogoUrl
                  }
                  alt=""
                  className="max-h-14 max-w-[160px] object-contain"
                />
                {activeShow.brandLogoUrl && !settingsClearBrandLogo ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSettingsClearBrandLogo(true);
                      setBrandLogoFile(null);
                    }}
                  >
                    {t(locale, "brandRemoveLogo")}
                  </Button>
                ) : (
                  <span className="text-xs text-slate-500">
                    {brandLogoFile ? brandLogoFile.name : t(locale, "brandDefault")}
                  </span>
                )}
              </div>
              <Input
                type="file"
                accept="image/*"
                className="border-slate-700 bg-slate-950"
                onChange={(event) => {
                  setBrandLogoFile(event.target.files?.[0] || null);
                  setSettingsClearBrandLogo(false);
                }}
              />
              <textarea
                value={brandHtmlDraft}
                onChange={(event) => setBrandHtmlDraft(event.target.value)}
                placeholder={t(locale, "brandIntroPlaceholder")}
                className="min-h-20 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <Input
                value={brandLinkDraft}
                onChange={(event) => setBrandLinkDraft(event.target.value)}
                placeholder={t(locale, "brandLinkPlaceholder")}
                className="border-slate-700 bg-slate-950"
              />
            </div>
            )}

            {settingsTab === "analytics" && (
            <>
            <div className="grid gap-2 rounded border border-slate-800 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wide text-slate-400">{t(locale, "analyticsTitle")}</p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={wpAnalyticsBusy || !activeShow}
                  onClick={() => activeShow && void loadWpAnalytics(activeShow.slug)}
                >
                  {t(locale, "analyticsRefresh")}
                </Button>
              </div>
              <p className="text-xs text-slate-500">{t(locale, "analyticsHelp")}</p>
              {wpAnalyticsMessage && <p className="text-xs text-slate-400">{wpAnalyticsMessage}</p>}
              {wpAnalytics && Object.keys(wpAnalytics.counts).length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs text-slate-300">
                  {Object.entries(wpAnalytics.counts).map(([type, total]) => (
                    <span key={type} className="rounded border border-slate-700 px-2 py-1">
                      {type}: {total}
                    </span>
                  ))}
                </div>
              )}
              {wpAnalytics && wpAnalytics.events.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-400">
                  {wpAnalytics.events.slice(0, 20).map((event, index) => (
                    <div key={`${event.created_at}-${index}`}>
                      {event.created_at} · {event.event_type}
                      {event.email ? ` · ${event.email}` : ""}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-3 grid gap-2 rounded border border-slate-800 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-wide text-slate-400">{t(locale, "accessLog")}</p>
                <span className="text-xs text-slate-500">{accessLogs.length} {t(locale, "logsLoaded")}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => activeShow && void downloadAccessLogs(activeShow.id, activeShow.slug)}>
                  {t(locale, "accessLogDownload")}
                </Button>
                <Button size="sm" variant="outline" onClick={() => activeShow && void clearAccessLogs(activeShow.id)}>
                  {t(locale, "accessLogClear")}
                </Button>
              </div>
            </div>
            </>
            )}

            {settingsTab === "publish" && (
            <>
            <div className="grid gap-2 rounded border border-slate-800 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-wide text-slate-400">{t(locale, "publishTitle")}</p>
                <span className="text-xs text-slate-500">
                  {t(locale, "publishFormats")}
                </span>
              </div>
              <p className="text-xs text-slate-400">{t(locale, "publishHelp")}</p>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 text-xs text-slate-300">
                  {t(locale, "publishWordPressAddress")}
                  <Input
                    value={publishSiteUrl}
                    onChange={(event) => setPublishSiteUrl(event.target.value)}
                    placeholder="https://www.example.org"
                    className="border-slate-700 bg-slate-950"
                  />
                </label>
                <label className="grid gap-1 text-xs text-slate-300">
                  {t(locale, "apiKeyPlaceholder")}
                  <Input
                    type="password"
                    autoComplete="off"
                    value={publishApiKey}
                    onChange={(event) => setPublishApiKey(event.target.value)}
                    className="border-slate-700 bg-slate-950"
                  />
                </label>
                <label className="grid gap-1 text-xs text-slate-300 md:col-span-2">
                  {t(locale, "publishOptionalShowHost")}
                  <Input
                    value={showPublicBaseUrl}
                    onChange={(event) => setShowPublicBaseUrl(event.target.value)}
                    placeholder="https://shows.example.org"
                    className="border-slate-700 bg-slate-950"
                  />
                </label>
              </div>
              <details className="rounded border border-slate-700 bg-slate-950 p-3 text-xs text-slate-300">
                <summary className="cursor-pointer font-medium">{t(locale, "publishSecureSetup")}</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5">
                  <li>{t(locale, "publishSetupPlugin")}</li>
                  <li>{t(locale, "publishManagedSetup")}</li>
                  <li>{t(locale, "publishSetupTest")}</li>
                </ol>
              </details>
              <p className="rounded border border-amber-900/70 bg-amber-950/25 p-2 text-xs text-amber-200">
                {t(locale, currentPublishRestriction() === "privateShow" ? "publishManagedPrivateHelp"
                  : currentPublishRestriction() === "verifiedOriginals" ? "publishVerifiedBlocked"
                  : "publishPublicFiles")}
              </p>
              <p className="text-xs text-slate-300">{t(locale, "offlinePrivacyHelp")}</p>
              {onlineUrl && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                  <a href={onlineUrl} target="_blank" rel="noreferrer" className="min-w-0 break-all hover:underline">
                    {onlineUrl}
                  </a>
                  <Button size="sm" variant="outline" onClick={() => void copyText(onlineUrl)}>
                    {t(locale, "copy")}
                  </Button>
                </div>
              )}
              {(webPublishBusy || webPublishProgress) && (
                <div className="grid gap-1 rounded border border-slate-800 bg-slate-950 p-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                    <span>{webPublishProgress?.message || t(locale, "publishBusy")}</span>
                    <span>{Math.max(0, Math.min(100, webPublishProgress?.percent ?? 0))}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded bg-slate-800">
                    <div
                      className={`h-full transition-[width] duration-300 ${
                        webPublishProgress?.stage === "originals" || webPublishProgress?.stage === "show_ready"
                          ? "bg-emerald-500"
                          : "bg-cyan-500"
                      }`}
                      style={{ width: `${Math.max(2, Math.min(100, webPublishProgress?.percent ?? 2))}%` }}
                    />
                  </div>
                  {webPublishProgress?.stage === "originals" &&
                  typeof webPublishProgress.originalsDone === "number" &&
                  typeof webPublishProgress.total === "number" ? (
                    <p className="text-[11px] text-slate-500">
                      {t(locale, "publishOriginalsProgress", {
                        done: webPublishProgress.originalsDone,
                        total: webPublishProgress.total
                      })}
                    </p>
                  ) : typeof webPublishProgress?.current === "number" &&
                    typeof webPublishProgress?.total === "number" ? (
                    <p className="text-[11px] text-slate-500">
                      {webPublishProgress.current}/{webPublishProgress.total}
                      {typeof webPublishProgress.skippedFiles === "number"
                        ? ` · ${webPublishProgress.skippedFiles} ${t(locale, "unchanged")}`
                        : ""}
                    </p>
                  ) : null}
                  {webPublishProgress?.stage === "show_ready" && webPublishProgress.folderUrl && (
                    <a
                      href={webPublishProgress.folderUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-emerald-300 hover:underline"
                    >
                      {webPublishProgress.folderUrl}
                    </a>
                  )}
                </div>
              )}
              {webExportProgress && (
                <div className="grid gap-1 rounded border border-slate-700 bg-slate-950/80 p-2 text-xs text-slate-300">
                  <div className="flex items-center justify-between gap-2">
                    <span>{webExportProgress.message}</span>
                    <span className="shrink-0 tabular-nums">
                      {webExportProgress.current !== undefined && webExportProgress.total !== undefined
                        ? webExportProgress.current + "/" + webExportProgress.total + " · "
                        : ""}
                      {webExportProgress.percent} %
                    </span>
                  </div>
                  <progress
                    aria-label={t(locale, "offlineExportProgress")}
                    className="h-2 w-full accent-cyan-500"
                    max={100}
                    value={webExportProgress.percent}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  className={needsUpload ? "publish-upload-pending" : undefined}
                  aria-describedby={needsUpload ? "online-publish-status" : undefined}
                  onClick={() => void publishCurrentShow()}
                  disabled={webPublishBusy || webExportBusy || settingsSaving ||
                    currentPublishRestriction() === "verifiedOriginals" ||
                    (currentPublishRestriction() === "privateShow" && !showPublicBaseUrl.trim())}
                >
                  {webPublishBusy ? t(locale, "publishBusy") : t(locale, "publishAction")}
                </Button>
                {showPublicBaseUrl.trim() && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void changeOnlineAccess(activeShow)}
                      disabled={webPublishBusy || webExportBusy || settingsSaving}
                    >
                      {t(locale, "publishVisibilityAction")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void changeOnlineAccess(activeShow, true)}
                      disabled={webPublishBusy || webExportBusy || settingsSaving}
                    >
                      {t(locale, "publishPrivateRevoke")}
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void exportShowWebsite(activeShow.id)}
                  disabled={webExportBusy || webPublishBusy || Boolean(currentPublishRestriction())}
                >
                  {webExportBusy ? t(locale, "exportZipBusy") : t(locale, "exportZip")}
                </Button>
                {([3840, 1920] as const).map((width) => (
                  <Button
                    key={width}
                    size="sm"
                    variant="outline"
                    onClick={() => void exportShowWebsite(activeShow.id, width)}
                    disabled={webExportBusy || webPublishBusy || settingsSaving}
                  >
                    HTML ZIP · {width === 3840 ? "4K" : "1920 px"}
                  </Button>
                ))}
                {webExportResult?.url && (
                  <a
                    href={webExportResult.url}
                    download={webExportResult.fileName}
                    className="rounded border border-cyan-700 bg-cyan-950/40 px-2 py-1 text-xs text-cyan-100 hover:bg-cyan-900/50"
                  >
                    {t(locale, "downloadZip")}
                  </a>
                )}
                {webExportResult?.previewUrl && (
                  <a
                    href={webExportResult.previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    {t(locale, "openPreview")}
                  </a>
                )}
              </div>
              {(webPublishResult || webExportResult) && (
                <div className="grid gap-2 rounded border border-slate-800 bg-slate-950 p-2 text-xs">
                  {webPublishResult && (
                    <p className="text-slate-300">
                      {t(locale, "publishLiveUnder")} <strong>{webPublishResult.folderUrl}</strong>
                    </p>
                  )}
                  {webExportResult?.savedPath && (
                    <p className="text-slate-300">
                      {t(locale, "publishZipUnder")} <strong>{webExportResult.savedPath}</strong>
                    </p>
                  )}
                  {(webPublishResult?.shortcode || webExportResult?.shortcode) && (
                    <div className="grid grid-cols-[1fr,auto] overflow-hidden rounded border border-slate-700">
                      <textarea
                        readOnly
                        rows={2}
                        value={webPublishResult?.shortcode || webExportResult?.shortcode || ""}
                        className="resize-none bg-transparent px-2 py-1 font-mono text-[11px] text-slate-200 outline-none"
                      />
                      <button
                        type="button"
                        className="border-l border-slate-700 px-3 text-slate-200 hover:bg-slate-800"
                        onClick={() =>
                          void copyText(webPublishResult?.shortcode || webExportResult?.shortcode || "")
                        }
                      >
                        {t(locale, "copy")}
                      </button>
                    </div>
                  )}
                  <p className="text-slate-500">
                    {(webPublishResult?.export || webExportResult)?.slideCount} Slides ·{" "}
                    {(webPublishResult?.export || webExportResult)?.trackCount} {t(locale, "musicTracks")}
                    {webPublishResult && typeof webPublishResult.uploadedFiles === "number"
                      ? ` · ${t(locale, "filesChanged", { n: webPublishResult.uploadedFiles })} · ${webPublishResult.skippedFiles ?? 0} ${t(locale, "unchanged")}`
                      : ""}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-3 grid gap-2 rounded border border-slate-800 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-wide text-slate-400">{t(locale, "videoExportTitle")}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void exportShowVideo4k(activeShow.id)} disabled={videoExportBusy}>
                  {videoExportBusy ? t(locale, "videoExportBusy") : t(locale, "videoExportAction")}
                </Button>
                {videoExportResult?.url && (
                  <>
                    <a
                      href={videoExportResult.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
                    >
                      Download Video ({videoExportResult.fileName})
                    </a>
                    {videoExportResult.subtitleUrl && videoExportResult.subtitleFileName && (
                      <a
                        href={videoExportResult.subtitleUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
                      >
                        {t(locale, "downloadSubtitles")} ({videoExportResult.subtitleFileName})
                      </a>
                    )}
                  </>
                )}
              </div>
              {videoExportResult && (
                <div className="grid gap-1 text-xs text-slate-400">
                  {videoExportResult.savedPath && <p>{t(locale, "savedUnder", { path: videoExportResult.savedPath })}</p>}
                  {videoExportResult.subtitleSavedPath && <p>{t(locale, "subtitlesUnder", { path: videoExportResult.subtitleSavedPath })}</p>}
                  <p>{t(locale, "exportDuration", { seconds: videoExportResult.durationSeconds })}</p>
                </div>
              )}
            </div>
            </>
            )}

            </fieldset>

            {showSettingsMessage && <p role="status" className="max-h-24 overflow-auto px-4 py-2 text-xs text-slate-300">{showSettingsMessage}</p>}
            <div className="z-20 mt-auto flex justify-between gap-2 border-t border-slate-800 bg-slate-900 px-4 py-3 shadow-[0_-10px_24px_rgba(2,6,23,0.9)]">
              <Button
                variant="outline"
                disabled={settingsSaving}
                onClick={async () => {
                  await removeShow(activeShow.id);
                  forceCloseShowSettings();
                }}
              >
                {t(locale, "deleteShow")}
              </Button>
              <Button
                onClick={() => void confirmSaveAndCloseShowSettings()}
                disabled={settingsSaving || subtitlePresetBusy}
              >
                {settingsSaving ? t(locale, "brandSaving") : t(locale, "saveAndClose")}
              </Button>
            </div>

            {settingsCloseConfirmOpen && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-4">
                <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-xl">
                  <p className="text-sm font-medium">{t(locale, "unsavedChangesTitle")}</p>
                  <p className="mt-2 text-sm text-slate-300">{t(locale, "unsavedChangesMessage")}</p>
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
                    <Button
                      variant="outline"
                      disabled={settingsSaving}
                      onClick={() => forceCloseShowSettings()}
                    >
                      {t(locale, "closeWithoutSaving")}
                    </Button>
                    <Button
                      disabled={settingsSaving}
                      onClick={() => void confirmSaveAndCloseShowSettings()}
                    >
                      {settingsSaving ? t(locale, "brandSaving") : t(locale, "saveChanges")}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {slideCreatorMode === "TEXT" && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4"
          onClick={() => {
            setSlideCreatorMode(null);
            setSlideCreateTarget(null);
          }}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="mb-2 text-sm font-medium">{t(locale, "createTextSlide")}</p>
            {slideCreateTarget && (
              <p className="mb-2 text-xs text-cyan-300">
                {t(locale, "insertAt", { side: slideCreateTarget.side === "before" ? t(locale, "insertBefore") : t(locale, "insertAfter"), id: slideCreateTarget.slideId })}
              </p>
            )}
            <form className="space-y-2" onSubmit={addTextSlide}>
              <div className="grid gap-2 md:grid-cols-[1fr,180px]">
                <textarea value={textSlideContent} onChange={(event) => setTextSlideContent(event.target.value)} placeholder={t(locale, "textSlidePlaceholder")} className="min-h-24 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                <div className="space-y-2">
                  <select className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" value={textSlideLayout} onChange={(event) => setTextSlideLayout((event.target.value as "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM"))}>
                    <option value="CENTER">Layout: Center (Default)</option>
                    <option value="SPLIT">Layout: Split</option>
                    <option value="LOWER_THIRD">Layout: Lower Third</option>
                    <option value="CUSTOM">Layout: Custom HTML/CSS</option>
                  </select>
                  <Button type="submit" variant="outline" className="w-full">{t(locale, "createTextSlide")}</Button>
                </div>
              </div>

              {textSlideLayout === "CUSTOM" && (
                <div className="space-y-2">
                  <textarea value={textSlideHtml} onChange={(event) => setTextSlideHtml(event.target.value)} placeholder="<div class='wrap'>Mein HTML</div>" className="min-h-28 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs" />
                  <textarea value={textSlideCss} onChange={(event) => setTextSlideCss(event.target.value)} placeholder=".wrap { display:flex; min-height:100%; align-items:center; justify-content:center; background:#000; color:#fff; }" className="min-h-20 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs" />
                  <Input value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder={t(locale, "templateName")} className="border-slate-700 bg-slate-950" />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => void saveTemplate()}>{t(locale, "saveTemplate")}</Button>
                    {templateMessage && <p className="text-xs text-slate-300">{templateMessage}</p>}
                  </div>
                  <div className="space-y-2">
                    {templates.map((template) => (
                      <div key={template.id} className="flex items-center justify-between rounded border border-slate-800 p-2 text-xs">
                        <span>{template.name}</span>
                        <div className="flex gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => applyTemplate(template)}>{t(locale, "load")}</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => void removeTemplate(template.id)}>{t(locale, "delete")}</Button>
                        </div>
                      </div>
                    ))}
                    {templates.length === 0 && <p className="text-xs text-slate-400">{t(locale, "noTemplates")}</p>}
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setSlideCreatorMode(null); setSlideCreateTarget(null); }}>
                  {t(locale, "close")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {slideCreatorMode === "YOUTUBE" && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4">
          <form onSubmit={saveYouTubeSlide} role="dialog" aria-modal="true" aria-labelledby="add-youtube-title"
            className="w-full max-w-xl space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-4"
            onKeyDown={(event) => { if (event.key === "Escape" && !youtubeBusy) closeYouTubeDialog(); }}
          >
            <h2 id="add-youtube-title" className="font-semibold">{t(locale, editingYouTubeSlideId ? "editYouTube" : "addYouTube")}</h2>
            <Input type="url" required autoFocus value={youtubeUrl} onChange={(event) => setYoutubeUrl(event.target.value)}
              aria-label={t(locale, "youtubeUrl")} aria-describedby="youtube-caption-hint" placeholder="https://youtu.be/…" className="border-slate-700 bg-slate-950" />
            <p id="youtube-caption-hint" className="text-xs text-slate-400">{t(locale, "youtubeCaptionHint")}</p>
            <p className="text-xs text-slate-400">{t(locale, "youtubeExportHint")}</p>
            {youtubeError && <p role="alert" className="text-sm text-red-300">{youtubeError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={youtubeBusy}>{t(locale, editingYouTubeSlideId ? "saveChanges" : "addYouTube")}</Button>
              <Button type="button" variant="outline" disabled={youtubeBusy} onClick={closeYouTubeDialog}>{t(locale, "close")}</Button>
            </div>
          </form>
        </div>
      )}

      {slideCreatorMode === "REDIRECT" && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4"
          onClick={() => {
            setSlideCreatorMode(null);
            setSlideCreateTarget(null);
          }}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="mb-2 text-sm font-medium">{t(locale, "createRedirectSlide")}</p>
            {slideCreateTarget && (
              <p className="mb-2 text-xs text-cyan-300">
                {t(locale, "insertAt", { side: slideCreateTarget.side === "before" ? t(locale, "insertBefore") : t(locale, "insertAfter"), id: slideCreateTarget.slideId })}
              </p>
            )}
            <form className="space-y-2" onSubmit={addRedirectSlide}>
              <Input value={redirectSlideUrl} onChange={(event) => setRedirectSlideUrl(event.target.value)} placeholder="https://zielseite.de" className="border-slate-700 bg-slate-950" />
              <div className="flex gap-2">
                <Button type="submit" variant="outline">{t(locale, "createRedirect")}</Button>
                <Button type="button" variant="outline" onClick={() => { setSlideCreatorMode(null); setSlideCreateTarget(null); }}>
                  {t(locale, "close")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingTextSlideId &&
        activeShow &&
        (() => {
          const slide = activeShow.slides.find((item) => item.id === editingTextSlideId);
          if (!slide || slide.type !== "TEXT") return null;
          return (
            <TextSlideEditor
              key={slide.id}
              title={t(locale, "editTextSlide")}
              initialText={slide.textContent || ""}
              initialLayout={(slide.textLayout as "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM") || "CENTER"}
              initialBlocks={slide.textBlocks}
              onClose={cancelEditTextSlide}
              onSave={saveTextSlideCanvas}
              onDuplicate={() => duplicateTextSlide(slide.id)}
            />
          );
        })()}

      {editingRedirectSlideId && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4"
          onClick={cancelEditRedirectSlide}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="mb-2 text-sm font-medium">{t(locale, "editRedirectSlide")}</p>
            <form className="space-y-2" onSubmit={saveEditedRedirectSlide}>
              <Input
                value={editingRedirectUrl}
                onChange={(event) => setEditingRedirectUrl(event.target.value)}
                placeholder="https://zielseite.de"
                className="border-slate-700 bg-slate-950"
              />
              {editingRedirectMessage && <p className="text-xs text-slate-300">{editingRedirectMessage}</p>}
              <div className="flex gap-2">
                <Button type="submit">{t(locale, "save")}</Button>
                <Button type="button" variant="outline" onClick={cancelEditRedirectSlide}>{t(locale, "close")}</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
    </LocaleProvider>
  );
}
