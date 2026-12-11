import { requireSessionUser } from "@/lib/route-auth";
import { deleteSubtitlePreset } from "@/lib/subtitle-preset-store";

export const runtime = "nodejs";

export async function DELETE(req: Request, { params }: { params: { presetId: string } }) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  await deleteSubtitlePreset(auth.session.user.id, params.presetId);
  return new Response(null, { status: 204 });
}
