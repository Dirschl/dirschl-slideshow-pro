import { autosortSlides, canAccessShow } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

type AutosortBody = {
  mode?: "NAME" | "DATE";
  confirm?: boolean;
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as AutosortBody;

  if (!body.confirm) {
    return new Response("Autosort needs explicit confirm=true", { status: 400 });
  }

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  const sorted = await autosortSlides(context.params.slideshowId, body.mode === "DATE" ? "DATE" : "NAME");

  return Response.json({ ok: true, sorted });
}
