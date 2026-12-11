import { canAccessShow, getShowById } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";
import { exportShowTo4kVideo } from "@/lib/video-export";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  const show = await getShowById(context.params.slideshowId);
  if (!show) {
    return new Response("Slideshow not found", { status: 404 });
  }

  try {
    const result = await exportShowTo4kVideo({
      id: show.id,
      slug: show.slug,
      defaultSlideMs: show.defaultSlideMs,
      transitionMs: show.transitionMs,
      blendMode: show.blendMode,
      subtitlesEnabled: show.subtitlesEnabled,
      subtitleBgColor: show.subtitleBgColor,
      subtitleCss: show.subtitleCss,
      slides: show.slides,
      tracks: show.tracks
    });

    return Response.json({ ok: true, export: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Export failed";
    return new Response(message, { status: 500 });
  }
}
