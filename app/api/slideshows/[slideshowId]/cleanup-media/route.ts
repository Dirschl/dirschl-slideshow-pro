import { cleanupOrphanDerivatives } from "@/lib/media-derivatives";
import { canAccessShow } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: { slideshowId: string };
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) return new Response("Not allowed", { status: 403 });

  try {
    const result = await cleanupOrphanDerivatives(context.params.slideshowId);
    return Response.json({ ok: true, cleanup: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cleanup failed";
    return new Response(message, { status: 500 });
  }
}
