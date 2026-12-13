import { canAccessShow, deleteShow, getShowById, updateShow } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";
import { getShowPublishRevision } from "@/lib/show-publish-revision";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

type UpdateShowBody = {
  title?: string;
  slug?: string;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ogImageUrl?: string | null;
  brandLogoUrl?: string | null;
  brandHtml?: string | null;
  brandLinkUrl?: string | null;
  seoIndex?: boolean;
  downloadsEnabled?: boolean;
  downloadEmailVerification?: boolean;
  shareEnabled?: boolean;
  audioEnabled?: boolean;
  subtitlesEnabled?: boolean;
  publicEnabled?: boolean;
  accessMode?: "public" | "token" | "token_email";
  accessToken?: string | null;
  defaultSlideMs?: number;
  transitionMs?: number;
  blendMode?: "HARD" | "SOFT";
  loopEnabled?: boolean;
  subtitleBgColor?: string;
  subtitleCss?: string | null;
  blurEdges?: boolean;
  watermarkUrl?: string | null;
  watermarkX?: number;
  watermarkY?: number;
  watermarkScale?: number;
  watermarkOpacity?: number;
  keyboardEnabled?: boolean;
  mutedByDefault?: boolean;
};

export async function GET(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id);
  if (!allowed) {
    return new Response("Not found", { status: 404 });
  }

  const show = await getShowById(context.params.slideshowId);
  return Response.json(
    { show: show && { ...show, publishRevision: getShowPublishRevision(show) } },
    {
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function PATCH(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as UpdateShowBody;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  const show = await updateShow(context.params.slideshowId, {
    title: body.title,
    slug: body.slug,
    description: body.description,
    seoTitle: body.seoTitle,
    seoDescription: body.seoDescription,
    ogImageUrl: body.ogImageUrl,
    brandLogoUrl: body.brandLogoUrl,
    brandHtml: body.brandHtml,
    brandLinkUrl: body.brandLinkUrl,
    seoIndex: body.seoIndex,
    downloadsEnabled: body.downloadsEnabled,
    downloadEmailVerification: body.downloadEmailVerification,
    shareEnabled: body.shareEnabled,
    audioEnabled: body.audioEnabled,
    subtitlesEnabled: body.subtitlesEnabled,
    publicEnabled: body.publicEnabled,
    accessMode: body.accessMode,
    accessToken: body.accessToken,
    defaultSlideMs: body.defaultSlideMs,
    transitionMs: body.transitionMs,
    blendMode: body.blendMode,
    loopEnabled: body.loopEnabled,
    subtitleBgColor: body.subtitleBgColor,
    subtitleCss: body.subtitleCss,
    blurEdges: body.blurEdges,
    watermarkUrl: body.watermarkUrl,
    watermarkX: body.watermarkX,
    watermarkY: body.watermarkY,
    watermarkScale: body.watermarkScale,
    watermarkOpacity: body.watermarkOpacity,
    keyboardEnabled: body.keyboardEnabled,
    mutedByDefault: body.mutedByDefault
  });

  return Response.json({ show });
}

export async function DELETE(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  await deleteShow(context.params.slideshowId);

  return Response.json({ ok: true });
}
