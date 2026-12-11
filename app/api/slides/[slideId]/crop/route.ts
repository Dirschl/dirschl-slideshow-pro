import { renderImageCrop4k } from "@/lib/image-crop";
import { derivativeFilenames, makeWebSlug, slideDisplayTitle } from "@/lib/media-names";
import { requireSessionUser } from "@/lib/route-auth";
import { canAccessShow, getSlideById, updateSlideImageCrop } from "@/lib/slideshow-store";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideId: string;
  };
};

type CropBody = {
  x?: number;
  y?: number;
  zoom?: number;
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const slide = await getSlideById(context.params.slideId);
  if (!slide) return new Response("Slide not found", { status: 404 });
  if (slide.type !== "IMAGE" || !slide.asset?.originalUrl) {
    return new Response("Only image slides can be cropped", { status: 400 });
  }

  const allowed = await canAccessShow(slide.slideshowId, auth.session.user.id, true);
  if (!allowed) return new Response("Not allowed", { status: 403 });

  const body = (await req.json()) as CropBody;

  try {
    const title = slideDisplayTitle({
      customSubtitle: slide.customSubtitle,
      useFileNameSubtitle: slide.useFileNameSubtitle,
      originalFileName: slide.originalFileName,
      assetOriginalFilename: slide.asset.originalFilename
    });
    const cropName = derivativeFilenames(makeWebSlug(title || "asset"), ".jpg").crop4k;

    const rendered = await renderImageCrop4k({
      originalUrl: slide.asset.originalUrl,
      crop: {
        x: Number(body.x ?? 0.5),
        y: Number(body.y ?? 0.5),
        zoom: Number(body.zoom ?? 1)
      },
      outputFileName: cropName
    });

    const updated = await updateSlideImageCrop(context.params.slideId, {
      cropX: rendered.crop.x,
      cropY: rendered.crop.y,
      cropZoom: rendered.crop.zoom,
      local4kUrl: rendered.local4kUrl
    });

    return Response.json({ slide: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Crop rendering failed";
    return new Response(message, { status: 500 });
  }
}
