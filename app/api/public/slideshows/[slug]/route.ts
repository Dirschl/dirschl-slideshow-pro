import { checkPublicShowAccess, isValidEmail } from "@/lib/public-access";
import { getPublicShowBySlug, logShowAccessEvent } from "@/lib/slideshow-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: {
    slug: string;
  };
};

export async function GET(_: Request, context: RouteContext) {
  const requestUrl = new URL(_.url);
  const show = await getPublicShowBySlug(context.params.slug);

  if (!show) {
    return new Response("Slideshow not found", { status: 404 });
  }

  const access = requestUrl.searchParams.get("access");
  const email = requestUrl.searchParams.get("email");
  const gate = checkPublicShowAccess(show, { accessToken: access });

  if (!gate.ok) {
    return Response.json({ error: "Access denied", requiresEmail: true }, { status: 403 });
  }

  if (gate.requiresEmail && !isValidEmail(email)) {
    return Response.json({ error: "Valid email required", requiresEmail: true }, { status: 400 });
  }

  await logShowAccessEvent({
    showId: show.id,
    email: gate.requiresEmail ? email : null,
    eventType: "SHOW_OPEN",
    detail: "api/public/slideshow"
  });

  const { members: _members, ...publicShow } = show;

  return Response.json(
    { show: publicShow },
    {
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}
