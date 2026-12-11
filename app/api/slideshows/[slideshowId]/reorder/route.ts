import { canAccessShow, normalizeSlidePositions, reorderSlides } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

type Body = {
  orderedSlideIds?: string[];
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as Body;
  if (!body.orderedSlideIds?.length) {
    return new Response("orderedSlideIds required", { status: 400 });
  }

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  try {
    const reordered = await reorderSlides(context.params.slideshowId, body.orderedSlideIds);
    if (!reordered) {
      return new Response("Invalid order payload", { status: 400 });
    }
    return Response.json({ ok: true, reordered });
  } catch (error) {
    // Self-heal leftover temp positions (UNIQUE collisions), then retry once.
    try {
      await normalizeSlidePositions(context.params.slideshowId);
      const reordered = await reorderSlides(context.params.slideshowId, body.orderedSlideIds);
      if (!reordered) {
        return new Response("Invalid order payload", { status: 400 });
      }
      return Response.json({ ok: true, reordered, repaired: true });
    } catch {
      const message = error instanceof Error ? error.message : "Reorder failed";
      return new Response(message, { status: 500 });
    }
  }
}
