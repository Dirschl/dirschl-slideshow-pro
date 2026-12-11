import { mkdir } from "fs/promises";
import { join } from "path";
import { coverJpeg } from "@/lib/image-tools";
import { canAccessShow, getShowById, updateShow } from "@/lib/slideshow-store";
import { getRuntimeStorageRoot, publicUrlToStoredPath } from "@/lib/runtime-storage";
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

  const body = (await req.json().catch(() => ({}))) as { slideId?: string };
  const show = await getShowById(context.params.slideshowId);
  if (!show) return new Response("Not found", { status: 404 });

  const slide = show.slides.find((item) => item.id === body.slideId);
  if (!slide?.asset) return new Response("Slide image required", { status: 400 });

  const sourceUrl =
    (slide.cropApplied && slide.asset.local4kUrl) ||
    slide.asset.local4kUrl ||
    slide.asset.webFhdUrl ||
    slide.asset.originalUrl;
  const sourcePath = publicUrlToStoredPath(sourceUrl);
  if (!sourcePath) return new Response("Source image missing", { status: 404 });

  const dir = join(getRuntimeStorageRoot(), "uploads", context.params.slideshowId, "og");
  await mkdir(dir, { recursive: true });
  const outPath = join(dir, `og-1200x630-${Date.now()}.jpg`);

  if (!(await coverJpeg(sourcePath, outPath, 1200, 630))) {
    return new Response("Could not generate the social preview image", { status: 422 });
  }

  const ogImageUrl = `/uploads/${context.params.slideshowId}/og/${outPath.split("/").pop()}`;
  const updated = await updateShow(context.params.slideshowId, { ogImageUrl });
  return Response.json({ show: updated, ogImageUrl });
}
