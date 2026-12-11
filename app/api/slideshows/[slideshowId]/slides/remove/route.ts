import { canAccessShow, deleteSlidesBulk } from "@/lib/slideshow-store";
import { deleteSlideUploadFolder } from "@/lib/media-derivatives";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

type Body = {
  slideIds?: string[] | "all";
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const slideIds = body.slideIds;
  if (slideIds !== "all" && (!Array.isArray(slideIds) || !slideIds.length)) {
    return new Response("slideIds or \"all\" required", { status: 400 });
  }

  const result = await deleteSlidesBulk(
    context.params.slideshowId,
    slideIds === "all" ? "all" : slideIds
  );

  // Folder cleanup after DB delete — originals in the show storage, not the user's library.
  for (const url of result.originalUrls) {
    try {
      await deleteSlideUploadFolder(url);
    } catch {
      // Best-effort cleanup; slide rows are already gone.
    }
  }

  return Response.json({
    ok: true,
    removed: result.removed
  });
}
