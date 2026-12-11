import { canAccessShow, deleteTrack, getTrackById } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    trackId: string;
  };
};

export async function DELETE(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const track = await getTrackById(context.params.trackId);

  if (!track) {
    return new Response("Track not found", { status: 404 });
  }

  const allowed = await canAccessShow(track.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  await deleteTrack(context.params.trackId);

  return Response.json({ ok: true });
}
