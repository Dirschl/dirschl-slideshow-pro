import { downloadsRequireEmail, resolveAccessMode, type AccessPolicyShow } from "./access-policy";

export function staticPublishRestriction(show: AccessPolicyShow) {
  if (resolveAccessMode(show) !== "public") return "privateShow" as const;
  if (downloadsRequireEmail(show)) return "verifiedOriginals" as const;
  return null;
}

export function securePublishTarget(value: string) {
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Die HTTPS-Adresse des Veröffentlichungsziels fehlt.");
  const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.search || url.hash) {
    throw new Error("Verwende eine HTTPS-Adresse ohne Zugangsdaten, Query oder Fragment.");
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export function privateShowHostEndpoint(value: string) {
  return new URL(securePublishTarget(value) + "/_sp/");
}

export const OFFLINE_CONSENT_HEADER = "X-Slideshow-Pro-Offline-Consent";

export function exportPrivacyRestriction(show: AccessPolicyShow, offline: boolean, confirmed: boolean) {
  if (!offline) return staticPublishRestriction(show);
  if (resolveAccessMode(show) !== "public" && !confirmed) return "offlineConsent" as const;
  return null;
}
