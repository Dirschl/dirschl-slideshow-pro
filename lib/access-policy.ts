/** View + download access policy for local app and published shows. */

export type AccessMode = "public" | "token" | "token_email";

export type AccessPolicyShow = {
  accessMode?: AccessMode | string | null;
  publicEnabled?: boolean | null;
  accessToken?: string | null;
  downloadsEnabled?: boolean | null;
  downloadEmailVerification?: boolean | null;
};

export function normalizeAccessMode(value: unknown): AccessMode {
  if (value === "public" || value === "token" || value === "token_email") return value;
  return "token";
}

/** Compat: derive mode from legacy publicEnabled when accessMode is missing. */
export function resolveAccessMode(show: AccessPolicyShow): AccessMode {
  if (show.accessMode === "public" || show.accessMode === "token" || show.accessMode === "token_email") {
    return show.accessMode;
  }
  // Legacy: protected shows always asked for email after token.
  return show.publicEnabled ? "public" : "token_email";
}

export function accessModeToPublicEnabled(mode: AccessMode): boolean {
  return mode === "public";
}

export function accessRequiresToken(mode: AccessMode): boolean {
  return mode === "token" || mode === "token_email";
}

export function accessRequiresEmail(mode: AccessMode): boolean {
  return mode === "token_email";
}

export function downloadsRequireEmail(show: AccessPolicyShow): boolean {
  return Boolean(show.downloadsEnabled) && Boolean(show.downloadEmailVerification);
}

export type AccessCheckResult = {
  ok: boolean;
  requiresToken: boolean;
  requiresEmail: boolean;
  reason?: "token" | "email";
};

/**
 * Gate for opening a show (token). Email is reported via requiresEmail;
 * callers still verify email format / magic-link session separately.
 */
export function checkShowAccess(
  show: AccessPolicyShow,
  input: { accessToken?: string | null; emailVerified?: boolean }
): AccessCheckResult {
  const mode = resolveAccessMode(show);

  if (mode === "public") {
    return { ok: true, requiresToken: false, requiresEmail: false };
  }

  const expected = (show.accessToken || "").trim();
  const provided = (input.accessToken || "").trim();
  if (!expected || !provided || expected !== provided) {
    return {
      ok: false,
      requiresToken: true,
      requiresEmail: mode === "token_email",
      reason: "token"
    };
  }

  const needsEmail = mode === "token_email";
  if (needsEmail && input.emailVerified === false) {
    return {
      ok: false,
      requiresToken: true,
      requiresEmail: true,
      reason: "email"
    };
  }

  return {
    ok: true,
    requiresToken: true,
    requiresEmail: needsEmail
  };
}
