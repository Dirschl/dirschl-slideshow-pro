import { canManageShow, clearShowAccessLogs, listShowAccessLogs } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

export async function GET(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canManageShow(context.params.slideshowId, auth.session.user.id);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") || 200);
  const logs = await listShowAccessLogs(context.params.slideshowId, limit);

  return Response.json({ logs });
}

export async function DELETE(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canManageShow(context.params.slideshowId, auth.session.user.id);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  await clearShowAccessLogs(context.params.slideshowId);
  return Response.json({ ok: true });
}
