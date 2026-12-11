import { requireSessionUser } from "@/lib/route-auth";
import { serveStoredFile } from "@/lib/runtime-storage";
import { canAccessShow } from "@/lib/slideshow-store";

export const runtime = "nodejs";

type RouteContext = {
  params: { path: string[] };
};

export async function GET(request: Request, context: RouteContext) {
  const segments = context.params.path;
  if (segments.some((segment) => segment === "." || segment === ".." || /[\\/]/.test(segment))) {
    return new Response("Not found", { status: 404 });
  }
  const [showId, exportId] = segments;
  if (!exportId?.startsWith("offline-")) return serveStoredFile("exports", segments, request);

  const auth = await requireSessionUser(request);
  if (!auth.ok) return auth.response;
  if (!(await canAccessShow(showId, auth.session.user.id, true))) {
    return new Response("Not allowed", { status: 403 });
  }

  const response = await serveStoredFile("offline-exports", segments, request);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function HEAD(request: Request, context: RouteContext) {
  const response = await GET(request, context);
  return new Response(null, { status: response.status, headers: response.headers });
}
