import { requireSessionUser } from "@/lib/route-auth";
import { publicUrlToStoredPath } from "@/lib/runtime-storage";
import { canAccessShow, getSlideById, updateSlide } from "@/lib/slideshow-store";
import { makeVideoPoster } from "@/lib/video-poster";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: { slideId: string } }) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;
  const slide = await getSlideById(params.slideId);
  if (!slide || slide.type !== "VIDEO") return new Response("Video not found", { status: 404 });
  if (!(await canAccessShow(slide.slideshowId, auth.session.user.id, true))) {
    return new Response("Not allowed", { status: 403 });
  }

  const form = await req.formData();
  const file = form.get("file");
  const frame = form.get("seconds");
  const automatic = form.get("automatic") === "1";
  if (automatic && slide.posterUrl) return Response.json({ slide });

  let posterUrl: string | null;
  if (file && typeof file !== "string") {
    if (!file.type.startsWith("image/")) return new Response("Image required", { status: 400 });
    posterUrl = await makeVideoPoster(slide.slideshowId, { image: file });
  } else if (slide.youtubeId) {
    posterUrl = await makeVideoPoster(slide.slideshowId, { youtubeId: slide.youtubeId });
  } else {
    const path = slide.asset?.originalUrl && publicUrlToStoredPath(slide.asset.originalUrl);
    const seconds = frame === null ? 0.5 : Number(frame);
    if (!path || !Number.isFinite(seconds) || seconds < 0) {
      return new Response("Invalid video or time", { status: 400 });
    }
    posterUrl = await makeVideoPoster(slide.slideshowId, { videoPath: path, seconds });
    if (!posterUrl && frame === null) posterUrl = await makeVideoPoster(slide.slideshowId, { videoPath: path });
  }

  if (!posterUrl) return new Response("Could not generate video poster", { status: 422 });
  const current = await getSlideById(slide.id);
  if (!current) return new Response("Video not found", { status: 404 });
  if (automatic && current.posterUrl) return Response.json({ slide: current });
  const updated = await updateSlide(slide.id, { posterUrl }, slide.youtubeId ?? undefined);
  if (!updated) return new Response("The video was changed. Reload the show and try again.", { status: 409 });
  return Response.json({ slide: updated });
}
