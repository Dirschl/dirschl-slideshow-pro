import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { resolveAccessMode } from "@/lib/access-policy";
import { privateShowHostEndpoint, securePublishTarget } from "@/lib/publish-safety";
import type { PublishTarget } from "@/lib/web-publish";
import type { exportShowToWebsiteBundle } from "@/lib/web-export";

type ManagedShow = Parameters<typeof exportShowToWebsiteBundle>[0];
type Operation = "publish" | "visibility" | "revoke";

async function deviceCredential(destination: string) {
  await db.$executeRaw`
    CREATE TABLE IF NOT EXISTS publish_devices (
      destination TEXT PRIMARY KEY NOT NULL,
      credential TEXT NOT NULL
    )
  `;
  const credential = randomBytes(32).toString("hex");
  await db.$executeRaw`
    INSERT INTO publish_devices (destination, credential)
    VALUES (${destination}, ${credential})
    ON CONFLICT (destination) DO NOTHING
  `;
  const [device] = await db.$queryRaw<Array<{ credential: string }>>`
    SELECT credential FROM publish_devices WHERE destination = ${destination}
  `;
  if (!device) throw new Error("Die Kopplung der App konnte nicht gespeichert werden.");
  return device.credential;
}

async function request(url: URL, init: RequestInit) {
  const response = await fetch(url, {
    ...init,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(25_000)
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(typeof result?.message === "string"
      ? result.message
      : "Aktualisiere das WordPress-Plugin und den Show-Host für die gemeinsame Veröffentlichung.");
  }
  return result;
}

function post(url: URL, headers: HeadersInit, body: Record<string, unknown>) {
  return request(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

export async function prepareManagedShow(show: ManagedShow, target: PublishTarget, operation: Operation) {
  if (!target.showPublicBaseUrl?.trim()) throw new Error("Die HTTPS-Adresse des Show-Hosts fehlt.");
  const site = securePublishTarget(target.siteUrl);
  const host = securePublishTarget(target.showPublicBaseUrl);
  const existingKey = target.apiKey.trim();
  const device = await deviceCredential(JSON.stringify([site, host, target.publisherId || "local"]));

  const wp = (action: string) => {
    const url = new URL(site + "/");
    url.searchParams.set("rest_route", "/slideshow-pro/v1/managed/" + action);
    return url;
  };
  const hostUrl = (action: string) => {
    const url = privateShowHostEndpoint(host);
    url.searchParams.set("action", action);
    return url;
  };
  const credentials = { "X-Slideshow-Pro-Device": device };
  const showRef = { showId: show.id, slug: show.slug, host };

  const pair = await post(wp("pair"), { ...credentials, "X-Slideshow-Pro-Key": existingKey }, { host });
  if (pair.protocol !== "managed-shows-v1" || pair.issuer !== site
      || typeof pair.publicKey !== "string" || !/^[a-f0-9]{64}$/.test(pair.publicKey)) {
    throw new Error("WordPress hat die Kopplung für dieses Veröffentlichungsziel nicht bestätigt.");
  }
  await post(hostUrl("pair-issuer"), { "X-Slideshow-Pro-Key": existingKey }, {
    issuer: pair.issuer, publicKey: pair.publicKey
  });

  // Verify Apache rewrites before moving any existing publicly served files.
  const routing = await request(new URL(host + "/_sp-route-check/"), { method: "GET" });
  if (routing.protocol !== "managed-shows-v1") throw new Error("Die Show-URL wird nicht zum gesicherten PHP-Player geroutet.");

  const mode = operation === "revoke" ? "revoked" : resolveAccessMode(show);
  const code = mode === "public" || mode === "revoked" ? null : show.accessToken?.trim() || null;
  const authorization = await post(wp("grant"), credentials, { ...showRef, operation, mode, code });
  if (typeof authorization.grant !== "string" || !authorization.grant) {
    throw new Error("WordPress hat keine Berechtigung für diese Show ausgestellt.");
  }
  const access = await post(hostUrl("manage"), { "X-Slideshow-Pro-Key": authorization.grant }, {
    slug: show.slug, code, emailPolicy: authorization.emailPolicy
  });
  const url = host + "/" + encodeURIComponent(show.slug) + "/";
  if (access.url !== url || access.mode !== mode) throw new Error("Der Show-Host hat die Freigabe nicht bestätigt.");

  async function register() {
    const result = await post(wp("register"), credentials, { ...showRef, title: show.title });
    if (result.folder_url !== url || typeof result.shortcode !== "string") {
      throw new Error("WordPress hat die Show-Adresse nicht bestätigt.");
    }
    return result.shortcode as string;
  }

  return { apiKey: authorization.grant as string, host, url, register };
}
