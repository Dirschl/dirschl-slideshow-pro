import { serveStoredFile } from "@/lib/runtime-storage";

export const runtime = "nodejs";

type RouteContext = {
  params: { path: string[] };
};

export async function GET(request: Request, context: RouteContext) {
  return serveStoredFile("uploads", context.params.path, request);
}

export async function HEAD(request: Request, context: RouteContext) {
  const response = await serveStoredFile("uploads", context.params.path, request);
  return new Response(null, { status: response.status, headers: response.headers });
}
