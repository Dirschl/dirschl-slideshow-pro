import { basename } from "path";
import { downloadsRequireEmail } from "@/lib/access-policy";
import { checkPublicShowAccess, isValidEmail } from "@/lib/public-access";
import { serveStoredFile } from "@/lib/runtime-storage";
import { getPublicShowBySlug, logShowAccessEvent } from "@/lib/slideshow-store";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slug: string;
  };
};

function resolveVariantUrl(
  slide: {
    asset: {
      originalUrl: string;
      local4kUrl: string | null;
      webFhdUrl: string | null;
    } | null;
  },
  variant: "original" | "4k" | "fhd"
) {
  if (!slide.asset) return null;
  if (variant === "4k") return slide.asset.local4kUrl || slide.asset.originalUrl;
  if (variant === "fhd") return slide.asset.webFhdUrl || slide.asset.originalUrl;
  return slide.asset.originalUrl;
}

function uploadsSegmentsFromSrc(src: string) {
  const withoutQuery = src.split(/[?#]/, 1)[0];
  const parts = withoutQuery.split("/").filter(Boolean);
  if (parts[0] !== "uploads") return null;
  return parts.slice(1);
}

function downloadFileName(originalFilename: string, variant: "original" | "4k" | "fhd") {
  const trimmed = originalFilename.trim() || "download";
  // Keep true original name for "original" so bulk resume matches on-disk files.
  if (variant === "original") return trimmed;
  const dot = trimmed.lastIndexOf(".");
  if (dot <= 0) return `${trimmed}-${variant}`;
  return `${trimmed.slice(0, dot)}-${variant}${trimmed.slice(dot)}`;
}

export async function GET(req: Request, context: RouteContext) {
  const requestUrl = new URL(req.url);
  const show = await getPublicShowBySlug(context.params.slug);
  if (!show) {
    return new Response("Slideshow not found", { status: 404 });
  }

  if (!show.downloadsEnabled) {
    return new Response("Downloads disabled", { status: 403 });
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
  if (downloadsRequireEmail(show) && !isValidEmail(email)) {
    return new Response("Valid email required for downloads", { status: 400 });
  }

  const slideId = requestUrl.searchParams.get("slideId") || "";
  // Downloads are originals only (4K/FHD are playback variants).
  const variant = "original" as const;
  const slide = show.slides.find((item) => item.id === slideId);
  if (!slide || !slide.asset) {
    return new Response("Slide not found", { status: 404 });
  }

  const targetUrl = resolveVariantUrl(slide, variant);
  if (!targetUrl || !targetUrl.startsWith("/uploads/")) {
    return new Response("Invalid download target", { status: 400 });
  }

  const segments = uploadsSegmentsFromSrc(targetUrl);
  if (!segments?.length) {
    return new Response("Invalid download path", { status: 400 });
  }

  await logShowAccessEvent({
    showId: show.id,
    email: gate.requiresEmail ? email : null,
    eventType: "DOWNLOAD",
    detail: `${slide.id}:${variant}:${slide.asset.originalFilename}`
  });

  const response = await serveStoredFile("uploads", segments, req);
  if (!response.ok) return response;

  const fileName = downloadFileName(slide.asset.originalFilename || basename(targetUrl), variant);
  const headers = new Headers(response.headers);
  headers.set("Content-Disposition", `attachment; filename="${fileName.replace(/"/g, "")}"`);
  headers.set("Cache-Control", "private, no-store");

  return new Response(response.body, {
    status: response.status,
    headers
  });
}
