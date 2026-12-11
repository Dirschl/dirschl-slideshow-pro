import { exportPrivacyRestriction, OFFLINE_CONSENT_HEADER } from "@/lib/publish-safety";
import { requireSessionUser } from "@/lib/route-auth";
import { canAccessShow, getShowById } from "@/lib/slideshow-store";
import { exportShowToWebsiteBundle, type WebsiteExportProgress } from "@/lib/web-export";

export const runtime = "nodejs";

type RouteContext = {
  params: { slideshowId: string };
};

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return auth.response;

  const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, true);
  if (!allowed) return new Response("Not allowed", { status: 403 });

  const show = await getShowById(context.params.slideshowId);
  if (!show) return new Response("Slideshow not found", { status: 404 });

  const width = new URL(req.url).searchParams.get("width");
  if (width !== null && width !== "1920" && width !== "3840") {
    return new Response("Unsupported export width", { status: 400 });
  }

  const restriction = exportPrivacyRestriction(show, width !== null, req.headers.get(OFFLINE_CONSENT_HEADER) === "yes");
  if (restriction === "offlineConsent") {
    return new Response("Bitte bestätige den lokalen Export ohne Zugriffsschutz.", { status: 409 });
  }
  if (restriction) {
    return new Response("Diese Show benötigt serverseitigen Zugriffsschutz. Verwende den Offline-HTML-Export.", {
      status: 409
    });
  }

  const runExport = async (onProgress?: (progress: WebsiteExportProgress) => void) => {
    const result = await exportShowToWebsiteBundle(show, {
      offlineWidth: width === "3840" ? 3840 : width === "1920" ? 1920 : undefined,
      siteBaseUrl: process.env.PUBLIC_SITE_URL || undefined,
      onProgress
    });
    const { cleanup: _cleanup, zipPath: _zipPath, folderPath: _folderPath, ...exportResult } = result;
    return { ok: true, export: exportResult };
  };

  if (req.headers.get("accept") === "application/x-ndjson") {
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        function send(event: object) {
          if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        }
        void runExport((progress) => send({ type: "progress", progress }))
          .then((result) => send({ type: "done", export: result.export }))
          .catch((error: unknown) => send({
            type: "error", message: error instanceof Error ? error.message : "Website export failed"
          }))
          .finally(() => { if (!cancelled) controller.close(); });
      },
      cancel() { cancelled = true; }
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no"
      }
    });
  }

  try {
    return Response.json(await runExport());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Website export failed";
    return new Response(message, { status: 500 });
  }
}
