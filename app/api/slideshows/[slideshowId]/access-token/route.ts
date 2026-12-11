import {
  canAccessShow,
  rotateShowAccessToken,
  setShowAccessToken
} from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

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

  let body: { token?: string } = {};
  try {
    body = (await req.json()) as { token?: string };
  } catch {
    body = {};
  }

  // Optional custom token (restore old value). Empty body → generate new.
  if (typeof body.token === "string" && body.token.trim()) {
    try {
      const result = await setShowAccessToken(context.params.slideshowId, body.token);
      return Response.json(result);
    } catch (error) {
      return new Response(error instanceof Error ? error.message : "Invalid token", { status: 400 });
    }
  }

  const result = await rotateShowAccessToken(context.params.slideshowId);
  return Response.json(result);
}
