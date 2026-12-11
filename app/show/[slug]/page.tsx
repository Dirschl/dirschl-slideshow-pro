import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SlideshowPlayer } from "@/components/slideshow/player";
import { DEFAULT_OG_IMAGE_ABSOLUTE_URL, withBrandDefaults } from "@/lib/brand-defaults";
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
    slide?: string;
    access?: string;
    email?: string;
  };
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const show = await getPublicShowBySlug(params.slug);

  if (!show) {
    return {
      title: "Slideshow nicht gefunden"
    };
  }

  const branded = withBrandDefaults(show);
  const title = branded.seoTitle || branded.title;
  const description = branded.seoDescription || branded.description || `${branded.title} slideshow`;
  const ogImage =
    branded.ogImageUrl && !branded.ogImageUrl.startsWith("/")
      ? branded.ogImageUrl
      : DEFAULT_OG_IMAGE_ABSOLUTE_URL;
  const allowIndex = resolveAccessMode(show) === "public" && Boolean(branded.seoIndex);

  return {
    title,
    description,
    robots: {
      index: allowIndex,
      follow: allowIndex
    },
    openGraph: {
      type: "website",
      title,
      description,
      images: [{ url: ogImage, width: 1280, height: 720, alt: "DIRSCHL Slideshow Pro" }]
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage]
    }
  };
}

export default async function PublicShowPage({ params, searchParams }: PageProps) {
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
          <h1 className="text-lg font-semibold">Zugriff auf Slideshow</h1>
          {accessRequiresToken(mode) && (
            <input type="text" name="access" defaultValue={access} placeholder="Zugriffstoken" className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          )}
          {gate.requiresEmail && (
            <input type="email" name="email" defaultValue={email} placeholder="E-Mail zur Verifizierung" className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          )}
          {searchParams?.slide && <input type="hidden" name="slide" value={searchParams.slide} />}
          <button type="submit" className="rounded-md border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800">Show öffnen</button>
        </form>
      </main>
    );
  }

  await logShowAccessEvent({
    showId: show.id,
    email: gate.requiresEmail ? email : null,
    eventType: "SHOW_OPEN",
    detail: "show/page"
  });

  const protectedShow = withProtectedPublicShow(show, { access, email });

  return (
    <main className="h-screen w-screen bg-black p-0">
      <SlideshowPlayer
        show={protectedShow}
        mode="fullscreen"
        context="public"
        initialSlideId={searchParams?.slide || null}
      />
    </main>
  );
}
