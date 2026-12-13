import { getSubtitleMode, parseYouTubeLink, SUBTITLE_MODES, type SubtitleMode } from "@/lib/slide-media";
import { readMediaTitle } from "@/lib/media-title";
import { publicUrlToStoredPath } from "@/lib/runtime-storage";
import {
  deleteSlideUploadFolder,
  updateSlideTitleAndDerivatives
} from "@/lib/media-derivatives";
import { canAccessShow, deleteSlide, getSlideById, updateSlide } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";
import { makeVideoPoster } from "@/lib/video-poster";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideId: string;
  };
};

type UpdateSlideBody = {
  youtubeUrl?: string;
  customSubtitle?: string | null;
  subtitleMode?: SubtitleMode;
  useFileNameSubtitle?: boolean;
  textContent?: string | null;
  textLayout?: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM" | null;
  textHtml?: string | null;
  textCss?: string | null;
  textBlocks?: Array<{
    id?: string;
    text?: string;
    x?: number;
    y?: number;
    w?: number;
    h?: number;
    align?: "left" | "center" | "right";
    fontSize?: number;
    color?: string;
    fontWeight?: "normal" | "bold";
  }> | null;
  redirectUrl?: string | null;
  durationMs?: number | null;
  transitionMs?: number | null;
  order?: number;
};

export async function PATCH(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as UpdateSlideBody;
  const slide = await getSlideById(context.params.slideId);

  if (!slide) {
    return new Response("Slide not found", { status: 404 });
  }

  const allowed = await canAccessShow(slide.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  if (body.subtitleMode !== undefined && !SUBTITLE_MODES.includes(body.subtitleMode)) {
    return new Response("Invalid subtitle mode", { status: 400 });
  }

  const youtubeLink = typeof body.youtubeUrl === "string" ? parseYouTubeLink(body.youtubeUrl) : null;
  if (body.youtubeUrl !== undefined) {
    if (!youtubeLink) return new Response("Ungültiger YouTube-Videolink.", { status: 400 });
    if (slide.type !== "VIDEO" || !slide.youtubeId) {
      return new Response("This slide is not a YouTube video.", { status: 400 });
    }
  }
  const posterUrl = youtubeLink && youtubeLink.id !== slide.youtubeId
    ? await makeVideoPoster(slide.slideshowId, { youtubeId: youtubeLink.id })
    : undefined;

  const mode = body.subtitleMode;
  const originalPath = slide.asset?.originalUrl && publicUrlToStoredPath(slide.asset.originalUrl);
  const metadataTitle = mode === "EXIF" && originalPath ? await readMediaTitle(originalPath, slide.type) : undefined;

  let assetUrls: {
    local4kUrl: string;
    webFhdUrl: string;
    thumb240Url: string | null;
  } | null = null;

  if (body.customSubtitle !== undefined || body.useFileNameSubtitle !== undefined) {
    const nextSubtitle =
      body.customSubtitle !== undefined ? body.customSubtitle : slide.customSubtitle;
    const nextUseFileName =
      body.useFileNameSubtitle !== undefined
        ? body.useFileNameSubtitle
        : Boolean(slide.useFileNameSubtitle);

    try {
      assetUrls = await updateSlideTitleAndDerivatives(slide, nextSubtitle, nextUseFileName);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Derivative rename failed";
      return new Response(message, { status: 500 });
    }
  }

  const updated = await updateSlide(context.params.slideId, {
    youtubeId: youtubeLink?.id,
    youtubeUrl: youtubeLink?.url,
    posterUrl,
    customSubtitle: body.customSubtitle,
    subtitleMode: mode ?? (body.customSubtitle !== undefined || body.useFileNameSubtitle !== undefined
      ? getSubtitleMode({
          ...slide,
          subtitleMode: null,
          customSubtitle: body.customSubtitle === undefined ? slide.customSubtitle : body.customSubtitle,
          useFileNameSubtitle: body.useFileNameSubtitle ?? slide.useFileNameSubtitle
        })
      : undefined),
    metadataTitle,
    useFileNameSubtitle: body.useFileNameSubtitle,
    textContent: body.textContent,
    textLayout: body.textLayout,
    textHtml: body.textHtml,
    textCss: body.textCss,
    textBlocks: body.textBlocks === undefined ? undefined : (body.textBlocks as never),
    redirectUrl: body.redirectUrl,
    durationMs: body.durationMs,
    transitionMs: body.transitionMs,
    order: body.order,
    assetLocal4kUrl: assetUrls?.local4kUrl,
    assetWebFhdUrl: assetUrls?.webFhdUrl,
    assetThumb240Url: assetUrls?.thumb240Url
  }, youtubeLink ? slide.youtubeId ?? undefined : undefined);

  if (youtubeLink && !updated) return new Response("The video was changed. Reload the show and try again.", { status: 409 });
  return Response.json({ slide: updated });
}

export async function DELETE(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const slide = await getSlideById(context.params.slideId);

  if (!slide) {
    return new Response("Slide not found", { status: 404 });
  }

  const allowed = await canAccessShow(slide.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  const originalUrl = slide.asset?.originalUrl || null;
  await deleteSlide(context.params.slideId);
  await deleteSlideUploadFolder(originalUrl);

  return Response.json({ ok: true });
}
