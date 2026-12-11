import { checkPublicShowAccess, isValidEmail } from "@/lib/public-access";
import { resolveShowAssetPath } from "@/lib/public-media";
import { serveStoredFile } from "@/lib/runtime-storage";
import { getPublicShowBySlug } from "@/lib/slideshow-store";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slug: string;
  };
};

function uploadsSegmentsFromSrc(src: string) {
  const withoutQuery = src.split(/[?#]/, 1)[0];
  const parts = withoutQuery.split("/").filter(Boolean);
  if (parts[0] !== "uploads") return null;
  return parts.slice(1);
}

export async function GET(req: Request, context: RouteContext) {
  const requestUrl = new URL(req.url);
  const show = await getPublicShowBySlug(context.params.slug);
  if (!show) {
    return new Response("Slideshow not found", { status: 404 });
  }

  const access = requestUrl.searchParams.get("access");
  const email = requestUrl.searchParams.get("email");
  const gate = checkPublicShowAccess(show, { accessToken: access });

  if (!gate.ok) {
    return new Response("Access denied", { status: 403 });
  }
  if (gate.requiresEmail && !isValidEmail(email)) {
    return new Response("Valid email required", { status: 400 });
  }

  const src = requestUrl.searchParams.get("src") || "";
  const allowedSrc = resolveShowAssetPath(show, src);
  if (!allowedSrc) {
    return new Response("Media not found", { status: 404 });
  }

  const segments = uploadsSegmentsFromSrc(allowedSrc);
  if (!segments?.length) {
    return new Response("Invalid media path", { status: 400 });
  }

  const response = await serveStoredFile("uploads", segments, req);
  if (!response.ok) return response;

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, max-age=300");
  headers.set("X-Content-Type-Options", "nosniff");

  return new Response(response.body, {
    status: response.status,
    headers
  });
}

export async function HEAD(req: Request, context: RouteContext) {
  return GET(req, context);
}
