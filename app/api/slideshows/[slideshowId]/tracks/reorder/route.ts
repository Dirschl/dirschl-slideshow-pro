import { canAccessShow, reorderTracks } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

type Body = {
  orderedTrackIds?: string[];
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as Body;
  if (!body.orderedTrackIds?.length) {
    return new Response("orderedTrackIds required", { status: 400 });
  }

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  const reordered = await reorderTracks(context.params.slideshowId, body.orderedTrackIds);
  if (!reordered) {
    return new Response("Invalid order payload", { status: 400 });
  }

  return Response.json({ ok: true, reordered });
}
