/** Local desktop app: no login. Public share uses access token + email instead. */
export function isLocalAccessControlDisabled() {
  return true;
}

export function configuredSuperuserId() {
  return (process.env.SUPERUSER_ID || "local").trim() || "local";
}
