import {
  checkShowAccess,
  resolveAccessMode,
  type AccessPolicyShow
} from "@/lib/access-policy";

export type PublicShowShape = AccessPolicyShow;

export function isValidEmail(value: string | null | undefined) {
  if (!value) return false;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Gate for opening a show.
 * emailVerified: true when magic-link session exists (WP) or legacy format-only email param is accepted for local preview.
 */
export function checkPublicShowAccess(
  show: PublicShowShape,
  input: { accessToken?: string | null; emailVerified?: boolean }
) {
  const result = checkShowAccess(show, {
    accessToken: input.accessToken,
    emailVerified: input.emailVerified
  });
  const mode = resolveAccessMode(show);

  return {
    ok: result.ok,
    requiresToken: result.requiresToken,
    requiresEmail: result.requiresEmail || mode === "token_email",
    reason: result.reason,
    accessMode: mode
  };
}
