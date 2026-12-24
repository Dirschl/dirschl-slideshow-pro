"use client";

import Script from "next/script";
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type PointerEvent as ReactPointerEvent, type Ref, type TouchEvent as ReactTouchEvent
} from "react";
import { useLocale } from "@/components/locale-provider";
import { withBrandDefaults } from "@/lib/brand-defaults";
import {
  canUseBulkFolderDownload,
  downloadOriginalsToFolder,
  isEmbeddedFrame
} from "@/lib/bulk-original-download";
import { resolveSlideSubtitle, type SubtitleMode } from "@/lib/slide-media";
import { resolveSubtitleRenderStyle, subtitleStyleToReactStyle } from "@/lib/subtitle-style";
import { ensureTextBlocks, renderTextBlocksHtml, type TextBlock } from "@/lib/text-blocks";

type Asset = {
  originalUrl: string;
  local4kUrl: string | null;
  webFhdUrl: string | null;
  thumb240Url?: string | null;
  originalFilename: string;
};

type Slide = {
  id: string;
  type: "IMAGE" | "VIDEO" | "TEXT" | "REDIRECT";
  originalFileName?: string | null;
  customSubtitle: string | null;
  subtitleMode?: SubtitleMode | null;
  metadataTitle?: string | null;
  youtubeId?: string | null;
  youtubeUrl?: string | null;
  posterUrl?: string | null;
  useFileNameSubtitle: boolean;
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
  asset: Asset | null;
};

type Track = {
  id: string;
  title: string | null;
  artist?: string | null;
  asset: Asset;
};

type Show = {
  id: string;
  slug?: string;
  title: string;
  defaultSlideMs: number;
  transitionMs: number;
  blendMode?: "HARD" | "SOFT";
  loopEnabled: boolean;
  downloadsEnabled?: boolean;
  subtitlesEnabled?: boolean;
  subtitleBgColor: string;
  subtitleCss?: string | null;
  blurEdges?: boolean;
  watermarkUrl?: string | null;
  watermarkX?: number | null;
  watermarkY?: number | null;
  watermarkScale?: number | null;
  watermarkOpacity?: number | null;
  brandLogoUrl?: string | null;
  brandHtml?: string | null;
  brandLinkUrl?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  description?: string | null;
  keyboardEnabled: boolean;
  mutedByDefault: boolean;
  audioEnabled?: boolean;
  shareEnabled?: boolean;
  slides: Slide[];
  tracks: Track[];
};

type Props = {
  show: Show;
  mode?: "preview" | "fullscreen";
  context?: "editor" | "public";
  initialSlideId?: string | null;
  autoFocus?: boolean;
  fit?: "contain" | "cover";
  showVideoControls?: boolean;
};

function resolveAssetUrl(asset: Asset, environment: "local" | "web", cropApplied = false) {
  if (cropApplied && asset.local4kUrl) {
    return asset.local4kUrl;
  }

  if (environment === "local") {
    return asset.local4kUrl || asset.webFhdUrl || asset.originalUrl;
  }

  return asset.webFhdUrl || asset.local4kUrl || asset.originalUrl;
}

export function SlideshowPlayer({
  show: rawShow,
  mode = "preview",
  context = "editor",
  initialSlideId = null,
  autoFocus = false,
  fit = "contain",
  showVideoControls = true
}: Props) {
  const { t } = useLocale();
  const show = useMemo(() => withBrandDefaults(rawShow), [rawShow]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(rawShow.mutedByDefault);
  const [trackIndex, setTrackIndex] = useState(0);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState(false);
  const [showThumbnailPanel, setShowThumbnailPanel] = useState(false);
  const [showFilmstrip, setShowFilmstrip] = useState(false);
  const [useThumbPreview, setUseThumbPreview] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [bulkDownloadStatus, setBulkDownloadStatus] = useState<string | null>(null);
  const [bulkDownloadBusy, setBulkDownloadBusy] = useState(false);
  const [videoControlsOpen, setVideoControlsOpen] = useState(false);
  const autoplayMutedVideo = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const videoControlsRef = useRef<HTMLDivElement | null>(null);
  const lastPointerPosition = useRef<{ screenX: number; screenY: number } | null>(null);
  const videoControlsTimer = useRef<number | null>(null);
  const videoPositionPointer = useRef<number | null>(null);
  const hideVideoControls = useCallback(() => {
    if (videoControlsTimer.current !== null) window.clearTimeout(videoControlsTimer.current);
    videoControlsTimer.current = null;
    videoPositionPointer.current = null;
    setVideoControlsOpen(false);
    if (videoControlsRef.current?.contains(document.activeElement)) {
      containerRef.current?.focus({ preventScroll: true });
    }
  }, []);
  const revealVideoControls = useCallback(() => {
    setVideoControlsOpen(true);
    if (videoControlsTimer.current !== null) window.clearTimeout(videoControlsTimer.current);
    videoControlsTimer.current = videoPositionPointer.current === null
      ? window.setTimeout(hideVideoControls, 3000)
      : null;
  }, [hideVideoControls]);
  const holdVideoPosition = useCallback((event: ReactPointerEvent<HTMLInputElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    videoPositionPointer.current = event.pointerId;
    revealVideoControls();
  }, [revealVideoControls]);
  const releaseVideoPosition = useCallback((event: { pointerId?: number }) => {
    if (videoPositionPointer.current === null ||
        (event.pointerId !== undefined && event.pointerId !== videoPositionPointer.current)) return;
    videoPositionPointer.current = null;
    revealVideoControls();
  }, [revealVideoControls]);
  useEffect(() => {
    if (!videoControlsOpen) return;
    const releaseOnBlur = () => releaseVideoPosition({});
    window.addEventListener("pointerup", releaseVideoPosition, true);
    window.addEventListener("pointercancel", releaseVideoPosition, true);
    window.addEventListener("blur", releaseOnBlur);
    return () => {
      window.removeEventListener("pointerup", releaseVideoPosition, true);
      window.removeEventListener("pointercancel", releaseVideoPosition, true);
      window.removeEventListener("blur", releaseOnBlur);
    };
  }, [releaseVideoPosition, videoControlsOpen]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const filmstripRef = useRef<HTMLDivElement | null>(null);
  const prevActiveRef = useRef(0);
  const fadeTimeoutRef = useRef<number | null>(null);
  const controlsTimeoutRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const stripHideTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressViewportClickUntilRef = useRef(0);
  const fullReadyRef = useRef<Set<string>>(new Set());
  const pausedBeforeScrubRef = useRef(false);

  const activeSlide = show.slides[activeIndex];
  useEffect(() => {
    hideVideoControls();
    return () => {
      if (videoControlsTimer.current !== null) window.clearTimeout(videoControlsTimer.current);
    };
  }, [activeSlide?.id, hideVideoControls]);

  const environment = useMemo(() => {
    if (typeof navigator !== "undefined" && navigator.userAgent.includes("Electron")) {
      return "local" as const;
    }

    return "web" as const;
  }, []);

  const publicAccessQuery = useMemo(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    const access = params.get("access");
    const email = params.get("email");
    const query = new URLSearchParams();
    if (access) query.set("access", access);
    if (email) query.set("email", email);
    return query.toString();
  }, []);

  function formatLabel(raw: string) {
    const trimmed = raw.normalize("NFC").trim();
    if (!trimmed) return "";
    return trimmed.replace(/\.[^./\\]+$/u, "").trim();
  }

  function buildDownloadName(fileName: string, variant: "original" | "4k" | "fhd") {
    const trimmed = fileName.trim();
    if (!trimmed) return variant === "original" ? "download" : `download-${variant}`;
    // Original downloads keep the photographer filename for resume/compare.
    if (variant === "original") return trimmed.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 180);
    const dot = trimmed.lastIndexOf(".");
    if (dot <= 0) return `${trimmed}-${variant}`;
    const base = trimmed.slice(0, dot);
    const ext = trimmed.slice(dot);
    return `${base}-${variant}${ext}`;
  }

  function buildDownloadHref(slide: Slide, variant: "original" | "4k" | "fhd") {
    if (!show.slug) return null;
    const query = new URLSearchParams();
    query.set("slideId", slide.id);
    query.set("variant", variant);
    if (publicAccessQuery) {
      const publicParams = new URLSearchParams(publicAccessQuery);
      const access = publicParams.get("access");
      const email = publicParams.get("email");
      if (access) query.set("access", access);
      if (email) query.set("email", email);
    }
    return `/api/public/slideshows/${encodeURIComponent(show.slug)}/download?${query.toString()}`;
  }

  const subtitle = activeSlide ? resolveSlideSubtitle(activeSlide) : "";
  const subtitlesEnabled = show.subtitlesEnabled !== false;
  const subtitleStyle = useMemo(
    () =>
      resolveSubtitleRenderStyle({
        subtitleCss: show.subtitleCss || null,
        subtitleBgColor: show.subtitleBgColor
      }),
    [show.subtitleBgColor, show.subtitleCss]
  );
  const subtitleHidden = subtitleStyle.hidden;
  const subtitleReactStyle = useMemo(() => subtitleStyleToReactStyle(subtitleStyle), [subtitleStyle]);
  const effectiveSlideMs = Math.max(
    1000,
    Number(activeSlide?.durationMs ?? show.defaultSlideMs) || 5000
  );
  const [videoSubtitleExpired, setVideoSubtitleExpired] = useState(false);
  const videoSubtitle = activeSlide?.type === "VIDEO" ? subtitle : "";
  useEffect(() => {
    setVideoSubtitleExpired(false);
    if (!videoSubtitle || useThumbPreview) return;
    const timer = window.setTimeout(() => setVideoSubtitleExpired(true), effectiveSlideMs);
    return () => window.clearTimeout(timer);
  }, [activeSlide?.id, effectiveSlideMs, useThumbPreview, videoSubtitle]);

  const goNextSlide = useCallback(() => {
    setActiveIndex((current) => {
      if (current >= show.slides.length - 1) {
        return show.loopEnabled ? 0 : current;
      }
      return current + 1;
    });
  }, [show.loopEnabled, show.slides.length]);

  const goPrevSlide = useCallback(() => {
    setActiveIndex((current) => {
      if (current <= 0) {
        return show.loopEnabled ? Math.max(show.slides.length - 1, 0) : 0;
      }
      return current - 1;
    });
  }, [show.loopEnabled, show.slides.length]);

  const clearScrubTimers = useCallback(() => {
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (stripHideTimerRef.current) {
      window.clearTimeout(stripHideTimerRef.current);
      stripHideTimerRef.current = null;
    }
  }, []);

  const scrubbingRef = useRef(false);

  const beginScrubNavigation = useCallback(() => {
    clearScrubTimers();
    setShowFilmstrip(true);
    setUseThumbPreview(true);
    setPaused((current) => {
      if (!scrubbingRef.current) {
        pausedBeforeScrubRef.current = current;
        scrubbingRef.current = true;
      }
      return true;
    });
    settleTimerRef.current = window.setTimeout(() => {
      setUseThumbPreview(false);
      settleTimerRef.current = null;
      scrubbingRef.current = false;
      setPaused(pausedBeforeScrubRef.current);
      stripHideTimerRef.current = window.setTimeout(() => {
        setShowFilmstrip(false);
        stripHideTimerRef.current = null;
      }, 1800);
    }, 500);
  }, [clearScrubTimers]);

  const nextTrack = useCallback(() => {
    if (!show.tracks.length) return;
    setTrackIndex((current) => (current >= show.tracks.length - 1 ? 0 : current + 1));
  }, [show.tracks.length]);

  const prevTrack = useCallback(() => {
    if (!show.tracks.length) return;
    setTrackIndex((current) => (current <= 0 ? show.tracks.length - 1 : current - 1));
  }, [show.tracks.length]);

  const interactionPaused = paused || showThumbnailPanel;
  const [youtubePlayingFor, setYoutubePlayingFor] = useState<string | null>(null);
  const youtubePlaying = !interactionPaused && Boolean(youtubePlayingFor && activeSlide?.id === youtubePlayingFor);
  useEffect(() => {
    setYoutubePlayingFor(null);
  }, [activeSlide?.id]);
  useEffect(() => {
    if (interactionPaused) setYoutubePlayingFor(null);
  }, [interactionPaused]);


  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!show.downloadsEnabled) return;
    if (isEmbeddedFrame()) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("downloadAll") !== "1") return;
    setShowThumbnailPanel(true);
    setBulkDownloadStatus(t("downloadAllClickOnce"));
    const clean = new URL(window.location.href);
    clean.searchParams.delete("downloadAll");
    window.history.replaceState({}, "", clean);
  }, [show.downloadsEnabled, t]);

  useEffect(() => {
    if (!activeSlide || interactionPaused) return;

    if (activeSlide.type === "VIDEO" || activeSlide.type === "REDIRECT") {
      return;
    }

    const timeout = window.setTimeout(
      goNextSlide,
      effectiveSlideMs
    );

    return () => window.clearTimeout(timeout);
  }, [activeSlide, interactionPaused, effectiveSlideMs, goNextSlide]);

  useEffect(() => {
    if (!show.keyboardEnabled) return;

    function isTypingTarget(target: EventTarget | null) {
      const element = target as HTMLElement | null;
      if (!element) return false;

      const tag = element.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || tag === "button") {
        return true;
      }

      if (element.isContentEditable) return true;
      return false;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) {
        return;
      }

      if (event.key === "Escape" && isCssFullscreen) {
        setIsCssFullscreen(false);
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: "slideshow-pro-fullscreen", active: false }, "*");
          }
        } catch {
          // Cross-origin parent may reject; ignore.
        }
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        beginScrubNavigation();
        goNextSlide();
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        beginScrubNavigation();
        goPrevSlide();
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const increase = event.key === "ArrowUp";
        const video = videoRef.current;
        if (video) {
          video.volume = Math.min(1, Math.max(0, video.volume + (increase ? 0.1 : -0.1)));
          if (increase) {
            autoplayMutedVideo.current = null;
            video.muted = false;
          }
          revealVideoControls();
        } else if (activeSlide?.type !== "VIDEO") {
          if (increase) nextTrack();
          else prevTrack();
        }
      }
      if (event.key.toLowerCase() === "m") {
        if (videoRef.current) {
          autoplayMutedVideo.current = null;
          videoRef.current.muted = !videoRef.current.muted;
          revealVideoControls();
        } else if (context === "editor" || show.audioEnabled === true) {
          setMuted((current) => !current);
        }
      }
      if (event.key === " ") {
        event.preventDefault();
        setPaused((current) => !current);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeSlide?.type,
    revealVideoControls,
    beginScrubNavigation,
    context,
    goNextSlide,
    goPrevSlide,
    isCssFullscreen,
    nextTrack,
    prevTrack,
    show.audioEnabled,
    show.keyboardEnabled
  ]);

  useEffect(() => {
    if (context !== "public") return;
    if (activeSlide?.type !== "REDIRECT" || !activeSlide.redirectUrl || interactionPaused) return;
    window.location.href = activeSlide.redirectUrl;
  }, [activeSlide, context, interactionPaused]);

  useEffect(() => {
    if (!audioRef.current) return;
    const audioAllowed = context === "editor" || show.audioEnabled === true;

    audioRef.current.muted = muted;
    if (activeSlide?.type === "VIDEO") {
      audioRef.current.pause();
      return;
    }

    if (!audioAllowed || interactionPaused) {
      void audioRef.current.pause();
      return;
    }

    void audioRef.current.play().catch(() => {
      // Browser autoplay policies can block audio until user interaction.
    });
  }, [context, muted, interactionPaused, trackIndex, show.audioEnabled, show.id, activeSlide?.type]);

  useEffect(() => {
    if (!videoRef.current) return;
    if (interactionPaused) {
      void videoRef.current.pause();
      return;
    }

    const video = videoRef.current;
    void video.play().catch((error: DOMException) => {
      if (error.name !== "NotAllowedError" || video !== videoRef.current || video.muted) return;
      autoplayMutedVideo.current = video;
      video.muted = true;
      void video.play().catch(() => {});
    });
  }, [activeIndex, interactionPaused]);

  const resolvedBlendMode = show.blendMode === "SOFT" ? "SOFT" : "HARD";
  const resolvedTransitionMs = Math.max(
    100,
    Number(activeSlide?.transitionMs ?? show.transitionMs) || 700
  );

  useEffect(() => {
    const previous = prevActiveRef.current;
    if (previous === activeIndex) return;

    if (fadeTimeoutRef.current) {
      window.clearTimeout(fadeTimeoutRef.current);
      fadeTimeoutRef.current = null;
    }

    const previousSlide = show.slides[previous];
    const currentSlide = show.slides[activeIndex];
    const canSoftFade =
      !useThumbPreview &&
      resolvedBlendMode === "SOFT" &&
      Boolean(previousSlide) &&
      Boolean(currentSlide) &&
      previousSlide?.type !== "VIDEO" &&
      currentSlide?.type !== "VIDEO";

    if (canSoftFade) {
      setPreviousIndex(previous);
      fadeTimeoutRef.current = window.setTimeout(() => {
        setPreviousIndex(null);
      }, resolvedTransitionMs);
    } else {
      setPreviousIndex(null);
    }

    prevActiveRef.current = activeIndex;
  }, [activeIndex, resolvedBlendMode, resolvedTransitionMs, show.slides, useThumbPreview]);

  useEffect(() => {
    setActiveIndex(0);
    setPreviousIndex(null);
    setTrackIndex(0);
    setShowThumbnailPanel(false);
    setShowFilmstrip(false);
    setUseThumbPreview(false);
    clearScrubTimers();
    fullReadyRef.current.clear();
    prevActiveRef.current = 0;
  }, [clearScrubTimers, show.id]);

  useEffect(() => {
    if (!initialSlideId) return;
    const nextIndex = show.slides.findIndex((slide) => slide.id === initialSlideId);
    if (nextIndex < 0) return;
    setActiveIndex(nextIndex);
    prevActiveRef.current = nextIndex;
  }, [initialSlideId, show.slides]);

  useEffect(() => {
    return () => {
      if (fadeTimeoutRef.current) {
        window.clearTimeout(fadeTimeoutRef.current);
      }
      if (controlsTimeoutRef.current) {
        window.clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimeoutRef.current) {
      window.clearTimeout(controlsTimeoutRef.current);
      controlsTimeoutRef.current = null;
    }
    if (context !== "public" || showThumbnailPanel) return;
    controlsTimeoutRef.current = window.setTimeout(() => {
      setControlsVisible(false);
      controlsTimeoutRef.current = null;
      if (actionsRef.current?.contains(document.activeElement)) {
        containerRef.current?.focus({ preventScroll: true });
      }
    }, 1800);
  }, [context, showThumbnailPanel]);

  useEffect(() => {
    revealControls();
  }, [revealControls, show.id]);

  useEffect(() => {
    if (typeof document === "undefined") return;

    function onFullscreenChange() {
      const host = containerRef.current;
      setIsNativeFullscreen(Boolean(host && document.fullscreenElement === host));
    }

    document.addEventListener("fullscreenchange", onFullscreenChange);
    onFullscreenChange();

    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!autoFocus || context !== "editor") return;
    containerRef.current?.focus({ preventScroll: true });
  }, [autoFocus, context, show.id]);

  const notifyParentFullscreen = useCallback((active: boolean) => {
    try {
      if (typeof window === "undefined") return;
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "slideshow-pro-fullscreen", active }, "*");
      }
    } catch {
      // Cross-origin parent may reject; ignore.
    }
  }, []);

  const setCssFullscreen = useCallback(
    (active: boolean) => {
      setIsCssFullscreen(active);
      notifyParentFullscreen(active);
    },
    [notifyParentFullscreen]
  );

  const restoreVideoSound = useCallback(() => {
    const video = videoRef.current;
    if (!video || interactionPaused || video !== autoplayMutedVideo.current || !video.muted || video.volume === 0) return false;
    autoplayMutedVideo.current = null;
    video.muted = false;
    void video.play().catch(() => {
      if (video !== videoRef.current || video.muted) return;
      autoplayMutedVideo.current = video;
      video.muted = true;
      void video.play().catch(() => {});
    });
    return true;
  }, [interactionPaused]);

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === "undefined") return;
    const host = containerRef.current;
    if (!host) return;

    try {
      if (document.fullscreenElement === host) {
        await document.exitFullscreen();
        setCssFullscreen(false);
        return;
      }

      if (isCssFullscreen) {
        setCssFullscreen(false);
        return;
      }

      restoreVideoSound();
      if (!document.fullscreenElement && typeof host.requestFullscreen === "function") {
        try {
          await host.requestFullscreen();
          return;
        } catch {
          setCssFullscreen(true);
          return;
        }
      }

      setCssFullscreen(true);
    } catch {
      setCssFullscreen(true);
    }
  }, [isCssFullscreen, restoreVideoSound, setCssFullscreen]);

  useEffect(() => {
    if (!isCssFullscreen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isCssFullscreen]);

  const onViewportClick = useCallback(() => {
    if (Date.now() < suppressViewportClickUntilRef.current) return;
    if (activeSlide?.type !== "IMAGE" && activeSlide?.type !== "VIDEO") return;
    if (restoreVideoSound() || (showVideoControls && activeSlide.type === "VIDEO" && videoRef.current && !videoControlsOpen)) {
      revealVideoControls();
      return;
    }
    hideVideoControls();
    setShowThumbnailPanel(true);
  }, [activeSlide?.type, hideVideoControls, restoreVideoSound, revealVideoControls, showVideoControls, videoControlsOpen]);

  const onTouchStart = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    if (showThumbnailPanel) return;
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, [showThumbnailPanel]);

  const onTouchEnd = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || showThumbnailPanel) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 40) return;

    suppressViewportClickUntilRef.current = Date.now() + 600;
    if (Math.abs(deltaX) >= Math.abs(deltaY) * 0.85) {
      beginScrubNavigation();
      if (deltaX < 0) goNextSlide();
      else goPrevSlide();
    } else if (videoRef.current) {
      revealVideoControls();
    } else if (deltaY < 0) {
      nextTrack();
    } else {
      prevTrack();
    }
    revealControls();
  }, [
    beginScrubNavigation,
    goNextSlide,
    goPrevSlide,
    nextTrack,
    prevTrack,
    revealControls,
    revealVideoControls,
    showThumbnailPanel
  ]);

  function selectSlideById(slideId: string) {
    const nextIndex = show.slides.findIndex((slide) => slide.id === slideId);
    if (nextIndex < 0) return;
    clearScrubTimers();
    setUseThumbPreview(false);
    setShowFilmstrip(false);
    setActiveIndex(nextIndex);
    prevActiveRef.current = nextIndex;
    setPaused(false);
    setShowThumbnailPanel(false);
  }

  function selectSlideFromStrip(slideId: string) {
    const nextIndex = show.slides.findIndex((slide) => slide.id === slideId);
    if (nextIndex < 0) return;
    beginScrubNavigation();
    setActiveIndex(nextIndex);
  }

  const activePrefersThumb =
    useThumbPreview &&
    Boolean(activeSlide?.id) &&
    !fullReadyRef.current.has(activeSlide.id) &&
    activeSlide?.type === "IMAGE";

  useEffect(() => {
    if (!showFilmstrip || !filmstripRef.current || !activeSlide) return;
    const activeButton = filmstripRef.current.querySelector<HTMLElement>(
      `[data-slide-id="${activeSlide.id}"]`
    );
    activeButton?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [activeIndex, activeSlide, showFilmstrip]);

  const currentTrack = show.tracks[trackIndex] ?? null;
  const currentTrackTitle = formatLabel(currentTrack?.title || currentTrack?.asset.originalFilename || "") || "-";
  const currentTrackArtist = (currentTrack?.artist || "").trim();
  const currentTrackLabel = currentTrackArtist ? `${currentTrackArtist} - ${currentTrackTitle}` : currentTrackTitle;

  const isFullscreen = mode === "fullscreen";
  const effectiveFullscreen = isFullscreen || isNativeFullscreen || isCssFullscreen;
  const uiFullscreen = isNativeFullscreen || isCssFullscreen;

  return (
    <div
      ref={containerRef}
      tabIndex={context === "editor" ? 0 : -1}
      className={`overflow-hidden bg-black ${
        isCssFullscreen
          ? "fixed inset-0 z-[2147483000] h-[100dvh] w-screen rounded-none border-0"
          : effectiveFullscreen
            ? "relative h-screen w-screen rounded-none border-0"
            : "relative rounded-2xl border border-slate-800"
      }`}
      onPointerMove={(event) => {
        if (event.buttons === 0) releaseVideoPosition(event);
        const { screenX, screenY } = event;
        if (lastPointerPosition.current?.screenX === screenX && lastPointerPosition.current.screenY === screenY) return;
        lastPointerPosition.current = { screenX, screenY };
        if (videoControlsOpen) revealVideoControls();
        revealControls();
      }}
      onPointerDown={revealControls}
    >
      <div
        className={`${!controlsVisible && !showThumbnailPanel ? "cursor-none" : "cursor-zoom-in"} ${
          effectiveFullscreen
            ? "absolute [container-type:inline-size] left-1/2 top-1/2 min-h-[180px] min-w-[320px] w-[min(100vw,calc(100vh*16/9))] h-[min(100vh,calc(100vw*9/16))] -translate-x-1/2 -translate-y-1/2"
            : "relative aspect-video w-full [container-type:inline-size]"
        }`}
        onClick={onViewportClick}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {!activeSlide && (
          <div className="flex h-full items-center justify-center text-slate-300">
            Keine Slides vorhanden.
          </div>
        )}

        {previousIndex !== null && !activePrefersThumb && show.slides[previousIndex] && !show.slides[previousIndex].youtubeId && (
          <SlideLayer
            slide={show.slides[previousIndex]}
            environment={environment}
            subtitle={subtitle || show.title}
            videoRef={null}
            goNextSlide={goNextSlide}
            fit={fit}
            blurEdges={Boolean(show.blurEdges) && fit !== "cover"}
            preferThumb={false}
            watermarkUrl={show.watermarkUrl}
            watermarkX={show.watermarkX}
            watermarkY={show.watermarkY}
            watermarkScale={show.watermarkScale}
            watermarkOpacity={show.watermarkOpacity}
          />
        )}

        {activeSlide && (
          <div
            className={`absolute inset-0 ${
              previousIndex !== null && !activePrefersThumb && resolvedBlendMode === "SOFT"
                ? "slide-fade-in"
                : ""
            }`}
            style={
              previousIndex !== null && !activePrefersThumb
                ? {
                    animationDuration: `${resolvedTransitionMs}ms`
                  }
                : undefined
            }
          >
            {activeSlide.youtubeId && /^[\w-]{11}$/.test(activeSlide.youtubeId) ? (
              <WebYouTubeSlide
                key={activeSlide.id}
                videoId={activeSlide.youtubeId}
                youtubeUrl={activeSlide.youtubeUrl}
                poster={activeSlide.posterUrl}
                subtitle={subtitlesEnabled && !subtitleHidden ? subtitle : ""}
                playing={youtubePlaying}
                autoPlay={!interactionPaused}
                onPlay={() => { setPaused(false); setYoutubePlayingFor(activeSlide.id); }}
                onEnd={() => { setYoutubePlayingFor(null); goNextSlide(); }}
              />
            ) : <SlideLayer
              slide={activeSlide}
              environment={environment}
              subtitle={subtitle || show.title}
              videoRef={videoRef}
              initialVideoMuted={show.mutedByDefault}
              goNextSlide={goNextSlide}
              fit={fit}
              blurEdges={Boolean(show.blurEdges) && fit !== "cover" && !activePrefersThumb}
              preferThumb={activePrefersThumb}
              onFullReady={(slideId) => {
                fullReadyRef.current.add(slideId);
              }}
              watermarkUrl={show.watermarkUrl}
              watermarkX={show.watermarkX}
              watermarkY={show.watermarkY}
              watermarkScale={show.watermarkScale}
              watermarkOpacity={show.watermarkOpacity}
            />}
          </div>
        )}

        {showVideoControls && videoControlsOpen && !showThumbnailPanel && activeSlide?.type === "VIDEO" && !activeSlide.youtubeId && videoRef.current && (
          <WebVideoControls
            controlsRef={videoControlsRef}
            video={videoRef.current}
            onMuteChange={() => { autoplayMutedVideo.current = null; }}
            onToggle={() => setPaused((current) => !current)}
            onInteract={revealVideoControls}
            onPositionPointerDown={holdVideoPosition}
            onPositionCaptureLost={releaseVideoPosition}
            onGallery={() => { hideVideoControls(); setShowThumbnailPanel(true); }}
          />
        )}

        {showFilmstrip && !showThumbnailPanel && !videoControlsOpen && !activeSlide?.youtubeId && (
          <div
            ref={filmstripRef}
            className="absolute inset-x-0 bottom-0 z-40 flex gap-2 overflow-x-auto bg-gradient-to-t from-black/90 via-black/70 to-transparent px-3 pb-3 pt-8"
            onClick={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
          >
            {show.slides.map((slide, index) => {
              const thumb = slide.type === "VIDEO" ? slide.posterUrl :
                (slide.cropApplied ? slide.asset?.local4kUrl : null) ||
                slide.asset?.thumb240Url ||
                slide.asset?.webFhdUrl ||
                slide.asset?.local4kUrl ||
                slide.asset?.originalUrl ||
                "";
              const isActive = index === activeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  data-slide-id={slide.id}
                  className={`h-14 w-24 shrink-0 overflow-hidden rounded border ${
                    isActive ? "border-cyan-300 ring-2 ring-cyan-400/50" : "border-white/20"
                  } bg-black`}
                  onClick={() => selectSlideFromStrip(slide.id)}
                  aria-label={`Slide ${index + 1}`}
                >
                  {thumb && (slide.type === "IMAGE" || slide.type === "VIDEO") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumb} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full items-center justify-center px-1 text-[10px] text-slate-300">
                      {slide.type === "TEXT" ? "Text" : slide.type === "VIDEO" ? "Video" : "Link"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {subtitlesEnabled && !subtitleHidden && subtitle && (!videoSubtitle || !videoSubtitleExpired) && (
          <div className="sp-subtitle pointer-events-none absolute z-10 leading-tight"
            style={subtitleReactStyle}
          >
            {subtitle}
          </div>
        )}

        {context === "public" && !showThumbnailPanel && (
          <div
            ref={actionsRef}
            className={`absolute right-4 top-4 z-20 flex gap-2 transition-opacity ${controlsVisible ? "opacity-100" : "opacity-0 [&>*]:pointer-events-none"}`}
            onClick={(event) => event.stopPropagation()}
            onFocus={revealControls}
            onKeyDown={revealControls}
          >
            {Boolean(show.downloadsEnabled) && activeSlide?.asset?.originalUrl && (
              <a
                href={buildDownloadHref(activeSlide, "original") || undefined}
                download={buildDownloadName(activeSlide.asset.originalFilename, "original")}
                className="grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-black/55 text-lg text-white shadow-lg backdrop-blur transition hover:scale-105 hover:bg-black/75 focus:outline-none focus:ring-2 focus:ring-cyan-300"
                aria-label={t("downloadOriginal")}
                title={t("downloadOriginal")}
              >
                ↓
              </a>
            )}
            {currentTrack && show.audioEnabled === true && (
              <button
                type="button"
                className="grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-black/55 text-lg text-white shadow-lg backdrop-blur transition hover:scale-105 hover:bg-black/75 focus:outline-none focus:ring-2 focus:ring-cyan-300"
                aria-label={muted ? t("muteOn") : t("muteOff")}
                title={muted ? t("muteOn") : t("muteOff")}
                onClick={() => setMuted((current) => !current)}
              >
                {muted ? "♪̸" : "♪"}
              </button>
            )}
            <button
              type="button"
              className="grid h-11 w-11 place-items-center rounded-full border border-white/30 bg-black/55 text-white shadow-lg backdrop-blur transition hover:scale-105 hover:bg-black/75 focus:outline-none focus:ring-2 focus:ring-cyan-300"
              aria-label={uiFullscreen ? t("fullscreenExit") : t("fullscreenEnter")}
              title={uiFullscreen ? t("fullscreenExit") : t("fullscreen")}
              onClick={() => void toggleFullscreen()}
            >
              {uiFullscreen ? (
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2" aria-hidden="true">
                  <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2" aria-hidden="true">
                  <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
                </svg>
              )}
            </button>
          </div>
        )}

        {showThumbnailPanel && (
          <div
            className="absolute inset-0 z-30 overflow-auto bg-black/90 p-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="text-sm text-slate-200">{t("galleryTitle")}</div>
              <div className="flex items-center gap-2">
                {Boolean(show.downloadsEnabled) &&
                  (canUseBulkFolderDownload() || isEmbeddedFrame()) && (
                  <button
                    type="button"
                    className="rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:bg-slate-800 disabled:opacity-50"
                    disabled={bulkDownloadBusy}
                    onClick={() => {
                      if (isEmbeddedFrame()) {
                        const url = new URL(window.location.href);
                        url.searchParams.set("downloadAll", "1");
                        url.searchParams.delete("fit");
                        url.searchParams.delete("controls");
                        const opened = window.open(url.toString(), "_blank", "noopener");
                        setBulkDownloadStatus(
                          opened ? t("downloadAllOpenTab") : t("downloadAllPopupBlocked")
                        );
                        return;
                      }
                      const items = show.slides
                        .filter((slide) => slide.asset?.originalUrl)
                        .map((slide, index) => {
                          const original =
                            (slide.originalFileName || slide.asset!.originalFilename || "").trim() ||
                            `slide-${String(index + 1).padStart(3, "0")}.bin`;
                          const fileName = original.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 180);
                          const subtitle = slide.customSubtitle?.trim();
                          const ext = (fileName.match(/\.[^.]+$/) || [""])[0];
                          const altNames =
                            subtitle && ext
                              ? [`${subtitle}${ext}`.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 180)]
                              : [];
                          return {
                            url: buildDownloadHref(slide, "original") || slide.asset!.originalUrl,
                            fileName,
                            altNames,
                            size: null
                          };
                        });
                      setBulkDownloadBusy(true);
                      setBulkDownloadStatus(null);
                      void downloadOriginalsToFolder(items, {
                        scope: show.slug || show.id,
                        onStatus: setBulkDownloadStatus
                      })
                        .catch((error: unknown) => {
                          setBulkDownloadStatus(
                            error instanceof Error ? error.message : t("downloadAllFailed")
                          );
                        })
                        .finally(() => setBulkDownloadBusy(false));
                    }}
                  >
                    {t("downloadAll")}
                  </button>
                )}
                <button
                  type="button"
                  className="rounded border border-slate-600 px-2 py-1 text-xs text-slate-100 hover:bg-slate-800"
                  onClick={() => setShowThumbnailPanel(false)}
                >
                  {t("close")}
                </button>
              </div>
            </div>
            {bulkDownloadStatus && (
              <p className="mb-3 text-xs text-slate-400">{bulkDownloadStatus}</p>
            )}
            {(show.brandLogoUrl || show.brandHtml) && (
              <div className="mb-5 flex flex-col items-center justify-center gap-3 px-4 text-center">
                {(() => {
                  const inner = (
                    <>
                      {show.brandLogoUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={show.brandLogoUrl} alt="" className="max-h-20 max-w-[220px] object-contain" />
                      )}
                      {show.brandHtml && (
                        <div
                          className="max-w-2xl text-sm text-slate-200 [&_a]:text-cyan-300 [&_a]:underline"
                          dangerouslySetInnerHTML={{ __html: show.brandHtml }}
                        />
                      )}
                    </>
                  );
                  if (show.brandLinkUrl) {
                    return (
                      <a href={show.brandLinkUrl} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-3">
                        {inner}
                      </a>
                    );
                  }
                  return inner;
                })()}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {show.slides.map((slide, index) => {
                const thumb = slide.type === "VIDEO" ? slide.posterUrl :
                  (slide.cropApplied ? slide.asset?.local4kUrl : null) ||
                  slide.asset?.thumb240Url ||
                  slide.asset?.webFhdUrl ||
                  slide.asset?.local4kUrl ||
                  slide.asset?.originalUrl ||
                  "";
                const label =
                  resolveSlideSubtitle(slide) ||
                  formatLabel(slide.originalFileName || slide.asset?.originalFilename || "") ||
                  `Slide ${index + 1}`;
                const isActive = index === activeIndex;
                const hasAsset = Boolean(slide.asset?.originalUrl);
                const allowDownloads = Boolean(show.downloadsEnabled) && hasAsset;
                const originalHref = allowDownloads ? buildDownloadHref(slide, "original") : null;

                return (
                  <div
                    key={slide.id}
                    className={`relative rounded-lg border p-2 text-left ${
                      isActive ? "border-cyan-400 ring-2 ring-cyan-500/40" : "border-slate-700"
                    }`}
                  >
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => selectSlideById(slide.id)}
                    >
                      <div className="aspect-video w-full overflow-hidden rounded bg-black">
                        {thumb && (slide.type === "IMAGE" || slide.type === "VIDEO") ? (
                          <img
                            src={thumb}
                            alt={label}
                            className="h-full w-full object-contain"
                          />
                        ) : slide.type === "TEXT" ? (
                          <div className="flex h-full items-center justify-center p-2 text-center text-xs text-slate-300">
                            <span className="max-h-full overflow-hidden break-words">
                              {(slide.textContent || "Leerer Text-Slide").trim()}
                            </span>
                          </div>
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-slate-300">{slide.type === "VIDEO" ? "Video" : "Redirect"}</div>
                        )}
                      </div>
                      <div className="mt-2 truncate text-xs text-slate-200">{label}</div>
                    </button>

                    {allowDownloads && originalHref && (
                      <a
                        href={originalHref}
                        download={buildDownloadName(slide.asset!.originalFilename, "original")}
                        className="absolute right-2 top-2 z-20 rounded border border-slate-700 bg-black/70 px-1.5 py-0.5 text-[10px] text-slate-100 hover:border-cyan-400"
                        aria-label={t("downloadOriginal")}
                        title={t("downloadOriginal")}
                        onClick={(event) => event.stopPropagation()}
                      >
                        ↓
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

      </div>

      {currentTrack && (
        <audio
          ref={audioRef}
          src={resolveAssetUrl(currentTrack.asset, environment)}
          loop={show.tracks.length <= 1}
          onEnded={nextTrack}
        />
      )}

      {!effectiveFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-3 py-2 text-xs text-slate-300">
          <div>
            Slide {Math.min(activeIndex + 1, show.slides.length)} / {show.slides.length}
          </div>
          <div>
            {t("playerStatus", {
              play: paused ? t("playerPaused") : t("playerPlaying"),
              mute: muted ? t("muteStateOn") : t("muteStateOff")
            })}
          </div>
          <div>
            Track: {currentTrackLabel} (↑/↓)
          </div>
        </div>
      )}
    </div>
  );
}

type YouTubeConnection = {
  play: () => void;
  pause: () => void;
  disconnect: () => void;
};

type YouTubeBridge = {
  connect: (frame: HTMLIFrameElement, videoId: string, notify: (state: string) => void, youtubeUrl?: string | null) => YouTubeConnection;
};

function WebYouTubeSlide({
  videoId, youtubeUrl, poster, subtitle, playing, autoPlay, onPlay, onEnd
}: {
  videoId: string;
  youtubeUrl?: string | null;
  poster?: string | null;
  subtitle: string;
  playing: boolean;
  autoPlay: boolean;
  onPlay: () => void;
  onEnd: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const end = useRef(onEnd);
  const manuallyStarted = useRef(playing);
  const [autoBlocked, setAutoBlocked] = useState(false);
  const [bridge, setBridge] = useState<YouTubeBridge>();
  const [visible, setVisible] = useState(false);
  const [ended, setEnded] = useState(false);
  const mounted = playing || (autoPlay && visible && !ended && !autoBlocked);
  manuallyStarted.current = playing;
  end.current = onEnd;

  useEffect(() => {
    if (!box.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio > 0.5) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: [0.5, 0.51] });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!bridge || !mounted || !frame.current) return;
    const player = bridge.connect(frame.current, videoId, (state) => {
      if (state === "blocked" && !manuallyStarted.current) setAutoBlocked(true);
      if (state === "ended") {
        setEnded(true);
        end.current();
      }
    }, youtubeUrl);
    return () => player.disconnect();
  }, [bridge, mounted, videoId, youtubeUrl]);

  return (
    <div ref={box} className="absolute inset-0 bg-black"
      onClick={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()} onTouchEnd={(event) => event.stopPropagation()}>
      <Script src="/sp-static-player.js" onReady={() => {
        setBridge((window as Window & { SlideshowYouTube?: YouTubeBridge }).SlideshowYouTube);
      }} />
      {mounted && bridge ? (
        <iframe ref={frame} title={subtitle || "YouTube"} referrerPolicy="origin" allowFullScreen
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" className="absolute inset-0 h-full w-full border-0" />
      ) : (
        <button type="button" className="absolute inset-0 grid w-full place-items-center text-white"
          aria-label="YouTube-Video mit Ton starten"
          onClick={() => { setEnded(false); onPlay(); }}>
          {poster && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={poster} alt="" className="absolute left-0 top-0 h-full w-full object-cover" />
          )}
          <span aria-hidden="true" className="relative rounded-full bg-black/80 px-5 py-3">▶</span>
        </button>
      )}
    </div>
  );
}

function WebVideoControls({
  controlsRef, video, onMuteChange, onToggle, onInteract, onPositionPointerDown, onPositionCaptureLost, onGallery
}: {
  controlsRef: Ref<HTMLDivElement>;
  video: HTMLVideoElement;
  onMuteChange: () => void;
  onToggle: () => void;
  onInteract: () => void;
  onPositionPointerDown: (event: ReactPointerEvent<HTMLInputElement>) => void;
  onPositionCaptureLost: (event: ReactPointerEvent<HTMLInputElement>) => void;
  onGallery: () => void;
}) {
  const read = useCallback(() => ({
    time: video.currentTime,
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    paused: video.paused,
    silent: video.muted || video.volume === 0
  }), [video]);
  const [state, setState] = useState(read);
  useEffect(() => {
    const changes = ["timeupdate", "loadedmetadata", "pause", "play", "volumechange"];
    const refresh = () => setState(read());
    changes.forEach((event) => video.addEventListener(event, refresh));
    refresh();
    return () => changes.forEach((event) => video.removeEventListener(event, refresh));
  }, [video, read]);

  return (
    <div ref={controlsRef} role="group" aria-label="Videosteuerung"
      className="absolute inset-x-2.5 bottom-2.5 z-40 flex cursor-auto items-center gap-2 rounded-xl border border-white/25 bg-black/80 p-2 text-white"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={onInteract} onFocus={onInteract} onKeyDown={onInteract}
      onTouchStart={(event) => event.stopPropagation()} onTouchEnd={(event) => event.stopPropagation()}
    >
      <button type="button" className="min-h-9 min-w-9 rounded bg-white/15" onClick={onToggle}
        aria-label={state.paused ? "Video abspielen" : "Video pausieren"}>{state.paused ? "▶" : "❚❚"}</button>
      <input type="range" min={0} max={state.duration} step={0.1} value={state.time}
        disabled={!state.duration} aria-label="Videoposition" className="min-w-8 flex-1 accent-cyan-300"
        onPointerDown={onPositionPointerDown} onLostPointerCapture={onPositionCaptureLost}
        onChange={(event) => { video.currentTime = Number(event.target.value); }} />
      <button type="button" className="min-h-9 min-w-9 rounded bg-white/15"
        aria-label={state.silent ? "Videoton einschalten" : "Videoton ausschalten"}
        onClick={() => {
          onMuteChange();
          if (state.silent && video.volume === 0) video.volume = 0.5;
          video.muted = !state.silent;
        }}>{state.silent ? "🔇" : "🔊"}</button>
      <button type="button" className="min-h-9 min-w-9 rounded bg-white/15" onClick={onGallery}
        aria-label="Bildübersicht">▦</button>
    </div>
  );
}

function SlideLayer({
  slide,
  environment,
  subtitle,
  videoRef,
  initialVideoMuted = true,
  goNextSlide,
  fit,
  blurEdges,
  preferThumb = false,
  onFullReady,
  watermarkUrl,
  watermarkX,
  watermarkY,
  watermarkScale,
  watermarkOpacity
}: {
  slide: Slide;
  environment: "local" | "web";
  subtitle: string;
  videoRef: { current: HTMLVideoElement | null } | null;
  initialVideoMuted?: boolean;
  goNextSlide: () => void;
  fit: "contain" | "cover";
  blurEdges: boolean;
  preferThumb?: boolean;
  onFullReady?: (slideId: string) => void;
  watermarkUrl?: string | null;
  watermarkX?: number | null;
  watermarkY?: number | null;
  watermarkScale?: number | null;
  watermarkOpacity?: number | null;
}) {
  const assignVideoRef = useCallback((element: HTMLVideoElement | null) => {
    if (element) element.muted = initialVideoMuted;
    if (videoRef) videoRef.current = element;
  }, [initialVideoMuted, videoRef]);
  const fullUrl =
    slide.asset
      ? resolveAssetUrl(slide.asset, environment, slide.type === "IMAGE" ? Boolean(slide.cropApplied) : false)
      : "";
  const thumbUrl =
    (slide.cropApplied ? slide.asset?.local4kUrl : null) ||
    slide.asset?.thumb240Url ||
    slide.asset?.webFhdUrl ||
    fullUrl;
  const mediaUrl = preferThumb ? thumbUrl || fullUrl : fullUrl;
  const showBlur =
    blurEdges &&
    !preferThumb &&
    fit !== "cover" &&
    Boolean(fullUrl) &&
    (slide.type === "IMAGE" || slide.type === "VIDEO");
  const markLeft = `${Math.min(1, Math.max(0, Number(watermarkX ?? 0.85))) * 100}%`;
  const markTop = `${Math.min(1, Math.max(0, Number(watermarkY ?? 0.85))) * 100}%`;
  const markWidth = `${Math.min(0.6, Math.max(0.05, Number(watermarkScale ?? 0.18))) * 100}%`;

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {showBlur && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={fullUrl}
          alt=""
          aria-hidden="true"
          decoding="async"
          className="pointer-events-none absolute inset-0 z-0 h-full w-full scale-125 object-cover opacity-80"
          style={{ filter: "blur(28px)", transform: "scale(1.25)" }}
        />
      )}
      {slide.type === "IMAGE" && slide.asset && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={mediaUrl}
          alt={subtitle}
          decoding="async"
          className={`relative z-[1] h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"}`}
          onLoad={() => {
            if (!preferThumb && fullUrl && mediaUrl === fullUrl) {
              onFullReady?.(slide.id);
            }
          }}
        />
      )}

      {slide.type === "VIDEO" && slide.asset && (
        <video
          key={slide.id}
          ref={assignVideoRef}
          className={`relative z-[1] h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"}`}
          src={mediaUrl}
          poster={slide.posterUrl || undefined}
          playsInline
          onEnded={goNextSlide}
        />
      )}

      {watermarkUrl && (slide.type === "IMAGE" || slide.type === "VIDEO") && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={watermarkUrl}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute z-[3] h-auto max-w-[40%] -translate-x-1/2 -translate-y-1/2 select-none"
          style={{ left: markLeft, top: markTop, width: markWidth, opacity: watermarkOpacity ?? 1 }}
        />
      )}

      {slide.type === "TEXT" && (
        <>
          {slide.textBlocks && slide.textBlocks.length > 0 ? (
            <div
              className="h-full w-full"
              dangerouslySetInnerHTML={{
                __html: renderTextBlocksHtml(
                  ensureTextBlocks({
                    textBlocks: slide.textBlocks,
                    textContent: slide.textContent,
                    textLayout: slide.textLayout
                  })
                )
              }}
            />
          ) : slide.textLayout === "CUSTOM" ? (
            <div className="h-full w-full overflow-auto">
              {slide.textCss && <style>{slide.textCss}</style>}
              <div
                className="h-full w-full"
                dangerouslySetInnerHTML={{
                  __html: slide.textHtml || `<div style="display:flex;min-height:100%;align-items:center;justify-content:center;background:#000;color:#fff;">${slide.textContent || "Textslide"}</div>`
                }}
              />
            </div>
          ) : slide.textLayout === "SPLIT" ? (
            <div className="grid h-full w-full grid-cols-2">
              <div className="flex items-center justify-center bg-black p-8 text-center text-2xl text-white">
                {slide.textContent || "Textslide"}
              </div>
              <div className="bg-slate-900" />
            </div>
          ) : slide.textLayout === "LOWER_THIRD" ? (
            <div className="relative h-full w-full bg-black">
              <div className="absolute bottom-0 left-0 right-0 bg-black/80 p-8 text-center text-2xl text-white">
                {slide.textContent || "Textslide"}
              </div>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center bg-black p-10 text-center text-xl text-slate-100 md:text-3xl">
              {slide.textContent || "Textslide"}
            </div>
          )}
        </>
      )}

      {slide.type === "REDIRECT" && null}
    </div>
  );
}
