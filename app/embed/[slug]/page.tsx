import { notFound } from "next/navigation";
import { SlideshowPlayer } from "@/components/slideshow/player";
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
    fit?: string;
    controls?: string;
  };
};

export default async function EmbedShowPage({ params, searchParams }: PageProps) {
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
      <main className="flex h-screen w-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
        <form method="GET" className="w-full max-w-md space-y-3 rounded-2xl border border-slate-700 bg-slate-900/95 p-4">
          <h1 className="text-lg font-semibold">Zugriff auf Slideshow</h1>
          {accessRequiresToken(mode) && (
            <input type="text" name="access" defaultValue={access} placeholder="Zugriffstoken" className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          )}
          {gate.requiresEmail && (
            <input type="email" name="email" defaultValue={email} placeholder="E-Mail zur Verifizierung" className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          )}
          {searchParams?.fit && <input type="hidden" name="fit" value={searchParams.fit} />}
          {searchParams?.controls && <input type="hidden" name="controls" value={searchParams.controls} />}
          <button type="submit" className="rounded-md border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800">Show öffnen</button>
        </form>
      </main>
    );
  }

  await logShowAccessEvent({
    showId: show.id,
    email: gate.requiresEmail ? email : null,
    eventType: "SHOW_OPEN",
    detail: "embed/page"
  });

  const fit = searchParams?.fit === "cover" ? "cover" : "contain";
  const showVideoControls = searchParams?.controls !== "0";
  const protectedShow = withProtectedPublicShow(show, { access, email });

  return (
    <main className="h-screen w-screen bg-black p-0">
      <div className="h-full w-full">
        <SlideshowPlayer
          show={protectedShow}
          mode="fullscreen"
          context="public"
          fit={fit}
          showVideoControls={showVideoControls}
        />
      </div>
    </main>
  );
}
