import { deleteTextTemplate } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    templateId: string;
  };
};

export async function DELETE(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  await deleteTextTemplate(context.params.templateId, auth.session.user.id);
  return Response.json({ ok: true });
}
