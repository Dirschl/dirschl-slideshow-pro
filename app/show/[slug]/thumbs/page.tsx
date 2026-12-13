import { resolveSlideSubtitle } from "@/lib/slide-media";
import { notFound } from "next/navigation";
import Link from "next/link";
import { withBrandDefaults } from "@/lib/brand-defaults";
import { accessRequiresToken, resolveAccessMode } from "@/lib/access-policy";
import { checkPublicShowAccess, isValidEmail } from "@/lib/public-access";
import { withProtectedPublicShow } from "@/lib/show-public-view";
import { getPublicShowBySlug, logShowAccessEvent } from "@/lib/slideshow-store";

export const dynamic = "force-dynamic";

type PageProps = {
  params: {
    slug: string;
  };
  searchParams?: {
    access?: string;
    email?: string;
  };
};

function formatLabel(raw: string) {
  const trimmed = raw.normalize("NFC").trim();
  if (!trimmed) return "";
  return trimmed.replace(/\.[^./\\]+$/u, "").trim();
}

function buildDownloadName(originalFilename: string, variant: "original" | "4k" | "fhd") {
  const normalized = (originalFilename || "asset").normalize("NFC").trim();
  const match = normalized.match(/^(.*?)(\.[^.]*)?$/);
  const base = (match?.[1] || "asset").trim() || "asset";
  const ext = (match?.[2] || "").trim();
  const suffix = variant === "original" ? "" : variant === "4k" ? "-4k" : "-fhd";
  return `${base}${suffix}${ext}`;
}

export default async function ShowThumbsPage({ params, searchParams }: PageProps) {
  const show = await getPublicShowBySlug(params.slug);
  if (!show) {
    notFound();
  }

  const access = searchParams?.access || "";
  const email = searchParams?.email || "";
  const gate = checkPublicShowAccess(show, { accessToken: access });
  const mode = resolveAccessMode(show);

  if (!gate.ok || (gate.requiresEmail && !isValidEmail(email))) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
        <form method="GET" className="w-full max-w-md space-y-3 rounded-2xl border border-slate-700 bg-slate-900/95 p-4">
          <h1 className="text-lg font-semibold">Zugriff auf Vorschauliste</h1>
          {accessRequiresToken(mode) && (
            <input type="text" name="access" defaultValue={access} placeholder="Zugriffstoken" className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          )}
          {gate.requiresEmail && (
            <input type="email" name="email" defaultValue={email} placeholder="E-Mail zur Verifizierung" className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          )}
          <button type="submit" className="rounded-md border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800">Thumbs öffnen</button>
        </form>
      </main>
    );
  }

  await logShowAccessEvent({
    showId: show.id,
    email: gate.requiresEmail ? email : null,
    eventType: "SHOW_OPEN",
    detail: "show/thumbs"
  });

  const accessQuery = new URLSearchParams();
  if (access) accessQuery.set("access", access);
  if (email) accessQuery.set("email", email);
  const querySuffix = accessQuery.toString() ? `?${accessQuery.toString()}` : "";
  const protectedShow = withBrandDefaults(withProtectedPublicShow(show, { access, email }));

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-4 text-slate-100">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-lg font-semibold">{protectedShow.title} · Vorschaubilder</h1>
        <Link
          href={`/show/${protectedShow.slug}${querySuffix}`}
          className="rounded-md border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800"
        >
          Zur Show
        </Link>
      </div>

      {(protectedShow.brandLogoUrl || protectedShow.brandHtml) && (
        <div className="mb-6 flex flex-col items-center justify-center gap-3 px-4 text-center">
          {(() => {
            const inner = (
              <>
                {protectedShow.brandLogoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={protectedShow.brandLogoUrl}
                    alt=""
                    className="max-h-20 max-w-[220px] object-contain"
                  />
                )}
                {protectedShow.brandHtml && (
                  <div
                    className="max-w-2xl text-sm text-slate-200 [&_a]:text-cyan-300 [&_a]:underline"
                    dangerouslySetInnerHTML={{ __html: protectedShow.brandHtml }}
                  />
                )}
              </>
            );
            if (protectedShow.brandLinkUrl) {
              return (
                <a
                  href={protectedShow.brandLinkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-col items-center gap-3"
                >
                  {inner}
                </a>
              );
            }
            return inner;
          })()}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {protectedShow.slides.map((slide, index) => {
          const label =
            resolveSlideSubtitle(slide) ||
            formatLabel(slide.originalFileName || slide.asset?.originalFilename || "") ||
            `Slide ${index + 1}`;
          const thumb = slide.type === "VIDEO" ? slide.posterUrl :
            slide.asset?.thumb240Url ||
            slide.asset?.webFhdUrl ||
            slide.asset?.local4kUrl ||
            slide.asset?.originalUrl ||
            "";

          const hasAsset = Boolean(slide.asset);
          const allowDownloads = Boolean(protectedShow.downloadsEnabled) && hasAsset;

          return (
            <div
              key={slide.id}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-2"
            >
              <Link
                href={`/show/${show.slug}?${new URLSearchParams({
                  slide: slide.id,
                  ...(access ? { access } : {}),
                  ...(email ? { email } : {})
                }).toString()}`}
                className="block hover:opacity-95"
              >
              <div className="aspect-video overflow-hidden rounded bg-black">
                {thumb && (slide.type === "IMAGE" || slide.type === "VIDEO") ? (
                  <img src={thumb} alt={label} className="h-full w-full object-contain" />
                ) : slide.type === "TEXT" ? (
                  <div className="flex h-full items-center justify-center text-xs text-slate-300">Text</div>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-300">{slide.type === "VIDEO" ? "Video" : "Redirect"}</div>
                )}
              </div>
              <div className="mt-2 truncate text-xs text-slate-200">{label}</div>
              </Link>

              {allowDownloads && (
                <div className="mt-2 flex justify-end">
                  <a
                    href={`/api/public/slideshows/${encodeURIComponent(show.slug)}/download?${new URLSearchParams({
                      slideId: slide.id,
                      variant: "original",
                      ...(access ? { access } : {}),
                      ...(email ? { email } : {})
                    }).toString()}`}
                    download={buildDownloadName(slide.asset!.originalFilename, "original")}
                    className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                    aria-label="Original herunterladen"
                    title="Original"
                  >
                    ↓
                  </a>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}
