import { randomBytes } from "crypto";
import { requireSessionUser } from "@/lib/route-auth";
import { canAccessShow, getShowById } from "@/lib/slideshow-store";
import { resolveSlideSubtitle, shortenedFilename } from "@/lib/slide-media";
import { defaultBrandHtml, withBrandDefaults } from "@/lib/brand-defaults";
import { resolveSubtitleRenderStyle, subtitleStyleToReactStyle } from "@/lib/subtitle-style";
import { staticPlayerHtml } from "@/lib/web-export";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: { slideshowId: string } }) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;
  if (!(await canAccessShow(params.slideshowId, auth.session.user.id))) {
    return new Response("Not allowed", { status: 403 });
  }
  const show = await getShowById(params.slideshowId);
  if (!show) return new Response("Show not found", { status: 404 });

  const brand = withBrandDefaults(show);
  const subtitleStyle = resolveSubtitleRenderStyle(show);
  const slides = show.slides.filter((slide) => slide.approvalStatus !== "REJECTED").map((slide) => ({
    id: slide.id,
    type: slide.type,
    src: slide.asset?.local4kUrl || slide.asset?.webFhdUrl || slide.asset?.originalUrl,
    thumb: slide.type === "VIDEO" ? slide.posterUrl : slide.asset?.thumb240Url,
    original: slide.type === "IMAGE" ? slide.asset?.originalUrl : undefined,
    originalName: slide.asset?.originalFilename,
    youtubeId: slide.youtubeId,
    youtubeUrl: slide.youtubeUrl,
    alt: slide.customSubtitle?.trim() || shortenedFilename(slide.originalFileName || slide.asset?.originalFilename),
    subtitle: resolveSlideSubtitle(slide),
    text: slide.textContent,
    html: slide.textHtml,
    css: slide.textCss,
    blocks: slide.textBlocks,
    url: slide.redirectUrl,
    durationMs: slide.durationMs,
    transitionMs: slide.transitionMs
  }));
  const tracks = show.tracks.filter((track) => track.approvalStatus !== "REJECTED").map((track) => ({
    title: track.title,
    src: track.asset.webFhdUrl || track.asset.local4kUrl || track.asset.originalUrl
  }));
  const config = {
    editor: true,
    title: show.title,
    slug: show.slug,
    defaultSlideMs: show.defaultSlideMs,
    transitionMs: show.transitionMs,
    blendMode: show.blendMode,
    loopEnabled: show.loopEnabled,
    keyboardEnabled: show.keyboardEnabled,
    mutedByDefault: show.mutedByDefault,
    audioEnabled: show.audioEnabled,
    blurEdges: show.blurEdges,
    subtitlesEnabled: show.subtitlesEnabled !== false && !subtitleStyle.hidden,
    subtitleStyle: show.subtitleCss?.trim() ? subtitleStyleToReactStyle(subtitleStyle) : undefined,
    downloadsEnabled: show.downloadsEnabled,
    shareEnabled: show.shareEnabled,
    brandLogo: brand.brandLogoUrl,
    brandHtml: brand.brandHtml || defaultBrandHtml("en"),
    brandLink: brand.brandLinkUrl,
    watermarkUrl: show.watermarkUrl,
    watermarkX: show.watermarkX,
    watermarkY: show.watermarkY,
    watermarkScale: show.watermarkScale,
    watermarkOpacity: show.watermarkOpacity,
    slides,
    tracks
  };

  const nonce = randomBytes(18).toString("base64");
  return new Response(staticPlayerHtml(show, config, undefined, nonce), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": `frame-ancestors 'self'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; script-src 'nonce-${nonce}'; object-src 'none'; form-action 'none'`,
      "Referrer-Policy": "strict-origin-when-cross-origin"
    }
  });
}
