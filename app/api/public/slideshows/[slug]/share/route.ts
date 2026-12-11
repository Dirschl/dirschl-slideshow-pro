import { headers } from "next/headers";
import { getShowBySlug } from "@/lib/slideshow-store";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slug: string;
  };
};

async function getAppBaseUrl() {
  const headerStore = await headers();
  const host = headerStore.get("host") || "localhost:3000";
  const protocol = host.includes("localhost") ? "http" : "https";
  return `${protocol}://${host}`;
}

function getShowPublicBaseUrl() {
  const configured = (process.env.SHOW_PUBLIC_BASE_URL || "https://show.dirschl.com").trim();
  return configured.replace(/\/+$/, "") || "https://show.dirschl.com";
}

export async function GET(_: Request, context: RouteContext) {
  const show = await getShowBySlug(context.params.slug);
  if (!show) {
    return new Response("Slideshow not found", { status: 404 });
  }

  const appBase = await getAppBaseUrl();
  const showBase = getShowPublicBaseUrl();
  const accessQuery =
    !show.publicEnabled && show.accessToken
      ? `access=${encodeURIComponent(show.accessToken)}`
      : "";
  const accessSuffix = accessQuery ? `?${accessQuery}` : "";

  // Online share targets the published subdomain; app embed remains available as fallback.
  const publicUrl = `${showBase}/${show.slug}/${accessSuffix}`;
  const embedUrl = `${showBase}/${show.slug}/index.html${accessSuffix}`;
  const appEmbedUrl = `${appBase}/embed/${show.slug}${accessSuffix}`;
  const heroQuery = [accessQuery, "fit=cover", "controls=0"].filter(Boolean).join("&");
  const heroUrl = `${showBase}/${show.slug}/index.html?${heroQuery}`;
  const heroIframe = `<iframe src="${heroUrl.replace(/&/g, "&amp;")}" title="${(show.title || "Slideshow").replace(/"/g, "&quot;")}" style="display:block;width:100%;height:clamp(420px,72vh,900px);border:0;background:#000" loading="eager" allow="autoplay; fullscreen" allowfullscreen></iframe>`;

  return Response.json({
    share: {
      title: show.seoTitle || show.title,
      description: show.seoDescription || show.description,
      publicUrl,
      embedUrl,
      heroUrl,
      appEmbedUrl,
      ogImageUrl: show.ogImageUrl,
      wordpressShortcode: `[slideshow_pro slug="${show.slug}" hero="yes" fit="cover"]`,
      iframe: `<iframe src="${embedUrl}" width="1280" height="720" style="border:0;max-width:100%;" loading="lazy" allow="autoplay; fullscreen" allowfullscreen></iframe>`,
      heroIframe
    }
  });
}
