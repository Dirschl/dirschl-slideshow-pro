import { requireSessionUser } from "@/lib/route-auth";
import { createSubtitlePreset, listSubtitlePresets } from "@/lib/subtitle-preset-store";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const presets = await listSubtitlePresets(auth.session.user.id);
  return Response.json({ presets }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return new Response("Invalid JSON", { status: 400 });
  }
  const { name, css, legacyId } = body as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 80 ||
      typeof css !== "string" || !css.trim() || css.length > 32_000) {
    return new Response("Invalid preset name or CSS", { status: 400 });
  }
  if (legacyId !== undefined &&
      (typeof legacyId !== "string" || !/^saved-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(legacyId))) {
    return new Response("Invalid legacy preset ID", { status: 400 });
  }

  const { preset, duplicate } = await createSubtitlePreset({
    userId: auth.session.user.id,
    name: name.trim(),
    css,
    legacyId
  });
  return Response.json({ preset }, { status: duplicate || !preset ? 409 : 201 });
}
