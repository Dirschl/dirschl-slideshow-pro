import { createTextTemplate, listTextTemplates } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type Body = {
  name?: string;
  html?: string;
  css?: string | null;
};

export async function GET(req: Request) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const templates = await listTextTemplates(auth.session.user.id);
  return Response.json({ templates });
}

export async function POST(req: Request) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as Body;
  if (!body.name?.trim() || !body.html) {
    return new Response("name and html are required", { status: 400 });
  }

  const template = await createTextTemplate({
    userId: auth.session.user.id,
    name: body.name.trim(),
    html: body.html,
    css: body.css || null
  });

  return Response.json({ template }, { status: 201 });
}
