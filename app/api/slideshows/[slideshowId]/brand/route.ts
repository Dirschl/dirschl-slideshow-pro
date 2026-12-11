import { mkdir, writeFile } from "fs/promises";
import { extname, join } from "path";
import { canAccessShow, updateShow } from "@/lib/slideshow-store";
import { getRuntimeStorageRoot } from "@/lib/runtime-storage";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

function safeExt(name: string, mime: string) {
  const fromName = extname(name || "").toLowerCase();
  if (fromName && [".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif"].includes(fromName)) {
    return fromName;
  }
  if (mime.includes("png")) return ".png";
  if (mime.includes("webp")) return ".webp";
  if (mime.includes("svg")) return ".svg";
  if (mime.includes("gif")) return ".gif";
  return ".jpg";
}

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) {
    return new Response("Not allowed", { status: 403 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return new Response("Invalid multipart body", { status: 400 });
  }

  const brandHtml = String(formData.get("brandHtml") ?? "");
  const brandLinkUrl = String(formData.get("brandLinkUrl") ?? "").trim();
  const clearLogo = String(formData.get("clearLogo") || "") === "1";
  const file = formData.get("logo");

  let brandLogoUrl: string | null | undefined = undefined;

  if (clearLogo) {
    brandLogoUrl = null;
  } else if (file instanceof File && file.size > 0) {
    if (!file.type.startsWith("image/")) {
      return new Response("Logo muss ein Bild sein", { status: 400 });
    }
    const dir = join(getRuntimeStorageRoot(), "uploads", context.params.slideshowId, "brand");
    await mkdir(dir, { recursive: true });
    const ext = safeExt(file.name, file.type);
    const fileName = `logo-${Date.now()}${ext}`;
    const absolute = join(dir, fileName);
    await writeFile(absolute, Buffer.from(await file.arrayBuffer()));
    brandLogoUrl = `/uploads/${context.params.slideshowId}/brand/${fileName}`;
  }

  const show = await updateShow(context.params.slideshowId, {
    brandHtml: brandHtml,
    brandLinkUrl: brandLinkUrl || null,
    ...(brandLogoUrl !== undefined ? { brandLogoUrl } : {})
  });

  return Response.json({ show });
}
