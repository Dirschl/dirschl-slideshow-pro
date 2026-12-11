import { createShow, listShowsForUser } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";
import { ensureStarterShow } from "@/lib/starter-show";

export const runtime = "nodejs";

type CreateShowBody = {
  title?: string;
  description?: string;
};

export async function GET(req: Request) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  if (auth.session.authenticationDisabled) {
    await ensureStarterShow(auth.session.user.id, req.headers.get("Accept-Language") || "");
  }
  const rows = await listShowsForUser(auth.session.user.id);

  const shows = rows.map((row) => ({
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    description: (row.description as string | null) ?? null,
    seoIndex: Boolean(row.seoIndex),
    updatedAt: String(row.updatedAt),
    _count: {
      slides: Number(row.slidesCount || 0),
      tracks: Number(row.tracksCount || 0)
    }
  }));

  return Response.json(
    { shows },
    {
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function POST(req: Request) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as CreateShowBody;

  const row = await createShow({
    userId: auth.session.user.id,
    title: body.title?.trim() || "Neue Slideshow",
    description: body.description?.trim()
  });

  return Response.json(
    {
      show: {
        id: String(row.id),
        slug: String(row.slug),
        title: String(row.title)
      }
    },
    { status: 201 }
  );
}
