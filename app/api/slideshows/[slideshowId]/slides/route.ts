import { parseYouTubeLink } from "@/lib/slide-media";
import { makeVideoPoster } from "@/lib/video-poster";
import { canAccessShow, createSlide } from "@/lib/slideshow-store";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

type CreateSlideBody = {
  type?: "IMAGE" | "VIDEO" | "TEXT" | "REDIRECT";
  originalFileName?: string;
  youtubeUrl?: string;
  customSubtitle?: string;
  useFileNameSubtitle?: boolean;
  textContent?: string;
  textLayout?: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
  textHtml?: string;
  textCss?: string;
  textBlocks?: Array<{
    id?: string;
    text?: string;
    x?: number;
    y?: number;
    w?: number;
    h?: number;
    align?: "left" | "center" | "right";
    fontSize?: number;
    color?: string;
    fontWeight?: "normal" | "bold";
  }>;
  redirectUrl?: string;
  durationMs?: number;
  transitionMs?: number;
  asset?: {
    originalFilename: string;
    originalUrl: string;
    local4kUrl?: string;
    webFhdUrl?: string;
  };
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json()) as CreateSlideBody;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  if (body.youtubeUrl !== undefined) {
    const link = typeof body.youtubeUrl === "string" ? parseYouTubeLink(body.youtubeUrl) : null;
    if (!link) return new Response("Ungültiger YouTube-Videolink.", { status: 400 });
    const posterUrl = await makeVideoPoster(context.params.slideshowId, { youtubeId: link.id });
    const slide = await createSlide(context.params.slideshowId, {
      type: "VIDEO", youtubeId: link.id, youtubeUrl: link.url, posterUrl, subtitleMode: "NONE", useFileNameSubtitle: false
    });
    return Response.json({ slide }, { status: 201 });
  }

  const slide = await createSlide(context.params.slideshowId, {
    type: body.type,
    originalFileName: body.originalFileName,
    customSubtitle: body.customSubtitle,
    useFileNameSubtitle: body.useFileNameSubtitle,
    textContent: body.textContent,
    textLayout: body.textLayout,
    textHtml: body.textHtml,
    textCss: body.textCss,
    textBlocks: body.textBlocks as never,
    redirectUrl: body.redirectUrl,
    durationMs: body.durationMs,
    transitionMs: body.transitionMs,
    asset: body.asset
  });

  return Response.json({ slide }, { status: 201 });
}
