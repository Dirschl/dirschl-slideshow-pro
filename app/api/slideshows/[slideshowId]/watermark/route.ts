import { mkdir, writeFile } from "fs/promises";
import { extname, join } from "path";
import { canAccessShow, updateShow } from "@/lib/slideshow-store";
import { getRuntimeStorageRoot } from "@/lib/runtime-storage";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: { slideshowId: string };
};

function safeExt(name: string, mime: string) {
  const fromName = extname(name || "").toLowerCase();
  if (fromName && [".png", ".webp", ".gif"].includes(fromName)) return fromName;
  if (mime.includes("png")) return ".png";
  if (mime.includes("webp")) return ".webp";
  return ".png";
}

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) return new Response("Not allowed", { status: 403 });

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return new Response("Invalid multipart body", { status: 400 });
  }

  const clear = String(formData.get("clear") || "") === "1";
  const x = Number(formData.get("x") ?? 0.85);
  const y = Number(formData.get("y") ?? 0.85);
  const scale = Number(formData.get("scale") ?? 0.18);
  const file = formData.get("file");

  let watermarkUrl: string | null | undefined = undefined;
  if (clear) {
    watermarkUrl = null;
  } else if (file instanceof File && file.size > 0) {
    if (!file.type.startsWith("image/")) {
      return new Response("Watermark must be an image (PNG preferred)", { status: 400 });
    }
    const dir = join(getRuntimeStorageRoot(), "uploads", context.params.slideshowId, "watermark");
    await mkdir(dir, { recursive: true });
    const fileName = `mark-${Date.now()}${safeExt(file.name, file.type)}`;
    await writeFile(join(dir, fileName), Buffer.from(await file.arrayBuffer()));
    watermarkUrl = `/uploads/${context.params.slideshowId}/watermark/${fileName}`;
  }

  const show = await updateShow(context.params.slideshowId, {
    ...(watermarkUrl !== undefined ? { watermarkUrl } : {}),
    watermarkX: Number.isFinite(x) ? x : 0.85,
    watermarkY: Number.isFinite(y) ? y : 0.85,
    watermarkScale: Number.isFinite(scale) ? scale : 0.18
  });

  return Response.json({ show });
}
