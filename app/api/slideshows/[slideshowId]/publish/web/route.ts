import { prepareManagedShow } from "@/lib/managed-publish";
import { securePublishTarget, staticPublishRestriction } from "@/lib/publish-safety";
import { requireSessionUser } from "@/lib/route-auth";
import { canAccessShow, getShowById } from "@/lib/slideshow-store";
import { getShowPublishRevision } from "@/lib/show-publish-revision";
import { publishShowToWordPress, type PublishProgress, type PublishTarget } from "@/lib/web-publish";

export const runtime = "nodejs";

type RouteContext = { params: { slideshowId: string } };

async function authorize(req: Request, { params }: RouteContext) {
  const auth = await requireSessionUser(req);
  if (!auth.ok) return { error: auth.response } as const;

  const publisherId = auth.session.user.id;
  if (!(await canAccessShow(params.slideshowId, publisherId, true))) {
    return { error: new Response("Not allowed", { status: 403 }) } as const;
  }
  const show = await getShowById(params.slideshowId);
  if (!show) return { error: new Response("Slideshow not found", { status: 404 }) } as const;

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object"
      || !("siteUrl" in body) || typeof body.siteUrl !== "string"
      || !("apiKey" in body) || typeof body.apiKey !== "string" || !body.apiKey.trim()) {
    return { error: new Response("WordPress-Adresse und API-Schlüssel erforderlich.", { status: 400 }) } as const;
  }
  try {
    const host = "showPublicBaseUrl" in body && typeof body.showPublicBaseUrl === "string" ? body.showPublicBaseUrl.trim() : "";
    const target: PublishTarget = {
      siteUrl: securePublishTarget(body.siteUrl),
      apiKey: body.apiKey.trim(),
      showPublicBaseUrl: host ? securePublishTarget(host) : undefined,
      publisherId
    };
    if (target.showPublicBaseUrl && auth.session.authenticationDisabled) {
      const httpHost = req.headers.get("host") || "";
      const origin = req.headers.get("origin");
      if (process.env.DISABLE_AUTH_LOCAL !== "1" || !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(httpHost)
          || (origin && origin !== "http://" + httpHost && origin !== "https://" + httpHost)) {
        return { error: new Response("Verwende die lokale Desktop-App zum Veröffentlichen.", { status: 403 }) } as const;
      }
    }
    return { show, target } as const;
  } catch (error) {
    return { error: new Response(error instanceof Error ? error.message : "Ungültiges Veröffentlichungsziel.", { status: 400 }) } as const;
  }
}

export async function POST(req: Request, context: RouteContext) {
  const authorized = await authorize(req, context);
  if (authorized.error) return authorized.error;
  const { show, target } = authorized;
  if (!target.showPublicBaseUrl && staticPublishRestriction(show)) {
    return new Response("Diese Show braucht einen Show-Host mit Zugriffsschutz.", { status: 409 });
  }

  const stream = new TransformStream();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();
  const send = async (event: string, value: unknown) => {
    await writer.write(encoder.encode("event: " + event + "\ndata: " + JSON.stringify(value) + "\n\n")).catch(() => {});
  };

  void (async () => {
    try {
      const report = async (progress: PublishProgress) => {
        await send("progress", progress);
        if (progress.stage === "show_ready" && progress.folderUrl) {
          await send("show_ready", {
            folderUrl: progress.folderUrl,
            shortcode: progress.shortcode || "",
            originalsPending: progress.originalsPending || 0
          });
        }
      };
      const publishRevision = getShowPublishRevision(show);
      const result = await publishShowToWordPress(show, target, report);
      await send("done", { ok: true, publish: result, publishRevision });
    } catch (error) {
      await send("error", { message: error instanceof Error ? error.message : "Publish failed" });
    } finally {
      await writer.close().catch(() => {});
    }
  })();

  return new Response(stream.readable, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive"
    }
  });
}

async function changeVisibility(req: Request, context: RouteContext, operation: "visibility" | "revoke") {
  const authorized = await authorize(req, context);
  if (authorized.error) return authorized.error;
  try {
    const managed = await prepareManagedShow(authorized.show, authorized.target, operation);
    await managed.register();
    return Response.json({ url: managed.url }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return new Response(error instanceof Error ? error.message : "Der Online-Zugriff konnte nicht geändert werden.", {
      status: 502
    });
  }
}

export function PATCH(req: Request, context: RouteContext) {
  return changeVisibility(req, context, "visibility");
}

export function DELETE(req: Request, context: RouteContext) {
  return changeVisibility(req, context, "revoke");
}
