import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { createUserProfile, ensureUser, initStore } from "@/lib/slideshow-store";
import { configuredSuperuserId, isLocalAccessControlDisabled } from "@/lib/security-flags";

const SESSION_COOKIE = "slideshow_session";
const SESSION_DAYS = 30;

function parseCookie(cookieHeader: string | null) {
  if (!cookieHeader) return new Map<string, string>();

  const pairs = cookieHeader.split(";").map((item) => item.trim()).filter(Boolean);
  const map = new Map<string, string>();

  for (const pair of pairs) {
    const index = pair.indexOf("=");
    if (index < 0) continue;
    map.set(pair.slice(0, index), decodeURIComponent(pair.slice(index + 1)));
  }

  return map;
}

function passwordDigest(password: string, saltHex: string) {
  return scryptSync(password, Buffer.from(saltHex, "hex"), 64).toString("hex");
}

type AuthRow = {
  user_id: string;
  password_salt: string;
  password_hash: string;
};

async function getAuthRow(userId: string) {
  await initStore();

  return (await db.$queryRawUnsafe<Array<AuthRow>>(
    `SELECT user_id, password_salt, password_hash FROM user_auth WHERE user_id = ? LIMIT 1`,
    userId
  ))[0];
}

export async function registerWithPassword(input: {
  id: string;
  name?: string;
  email?: string;
  password: string;
}) {
  await initStore();

  const userId = input.id.trim();
  if (!userId) {
    throw new Error("id is required");
  }

  if (input.password.length < 8) {
    throw new Error("password must be at least 8 chars");
  }

  await createUserProfile({
    id: userId,
    name: input.name,
    email: input.email
  });

  const superuserId = configuredSuperuserId().toLowerCase();
  const authStats = (await db.$queryRawUnsafe<Array<{ usersCount: number | bigint }>>(
    `SELECT COUNT(*) as usersCount FROM user_auth`
  ))[0];
  const superuserRow = (await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM users WHERE is_superuser = 1 LIMIT 1`
  ))[0];
  const usersCount = typeof authStats?.usersCount === "bigint" ? Number(authStats.usersCount) : Number(authStats?.usersCount || 0);
  const shouldBeSuperuser = usersCount === 0 || (!superuserRow && userId.toLowerCase() === superuserId);

  if (shouldBeSuperuser) {
    await db.$executeRawUnsafe(
      `UPDATE users SET is_superuser = 1, is_global_admin = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      userId
    );
  }

  const saltHex = randomBytes(16).toString("hex");
  const hashHex = passwordDigest(input.password, saltHex);

  await db.$executeRawUnsafe(
    `
      INSERT INTO user_auth (user_id, password_salt, password_hash)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        password_salt = excluded.password_salt,
        password_hash = excluded.password_hash,
        updated_at = CURRENT_TIMESTAMP
    `,
    userId,
    saltHex,
    hashHex
  );

  return ensureUser(userId);
}

export async function authenticateWithPassword(userId: string, password: string) {
  const row = await getAuthRow(userId);

  if (!row) return null;

  const actual = Buffer.from(passwordDigest(password, row.password_salt), "hex");
  const expected = Buffer.from(row.password_hash, "hex");

  if (actual.length !== expected.length) return null;
  if (!timingSafeEqual(actual, expected)) return null;

  return ensureUser(row.user_id);
}

export async function changePassword(input: {
  userId: string;
  currentPassword: string;
  newPassword: string;
}) {
  const row = await getAuthRow(input.userId);
  if (!row) {
    throw new Error("user auth not found");
  }

  const actual = Buffer.from(passwordDigest(input.currentPassword, row.password_salt), "hex");
  const expected = Buffer.from(row.password_hash, "hex");

  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new Error("invalid current password");
  }

  if (input.newPassword.length < 8) {
    throw new Error("new password must be at least 8 chars");
  }

  const saltHex = randomBytes(16).toString("hex");
  const hashHex = passwordDigest(input.newPassword, saltHex);

  await db.$executeRawUnsafe(
    `
      UPDATE user_auth
      SET password_salt = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
    `,
    saltHex,
    hashHex,
    input.userId
  );
}

export async function createSession(userId: string) {
  await initStore();

  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await db.$executeRawUnsafe(
    `INSERT INTO user_sessions (token, user_id, expires_at) VALUES (?, ?, ?)`,
    token,
    userId,
    expiresAt.toISOString()
  );

  return { token, expiresAt };
}

export async function deleteSession(token: string) {
  await initStore();

  await db.$executeRawUnsafe(`DELETE FROM user_sessions WHERE token = ?`, token);
}

export async function listUserSessions(userId: string) {
  await initStore();

  await db.$executeRawUnsafe(
    `DELETE FROM user_sessions WHERE user_id = ? AND expires_at <= ?`,
    userId,
    new Date().toISOString()
  );

  return db.$queryRawUnsafe<Array<{ token: string; expires_at: string; created_at: string }>>(
    `
      SELECT token, expires_at, created_at
      FROM user_sessions
      WHERE user_id = ?
      ORDER BY created_at DESC
    `,
    userId
  );
}

export async function deleteOtherSessions(userId: string, keepToken: string) {
  await initStore();
  await db.$executeRawUnsafe(
    `DELETE FROM user_sessions WHERE user_id = ? AND token <> ?`,
    userId,
    keepToken
  );
}

export async function getSessionUserFromRequest(req: Request) {
  await initStore();

  if (isLocalAccessControlDisabled()) {
    const superuserId = configuredSuperuserId() || "Dirschl";
    await createUserProfile({
      id: superuserId,
      name: superuserId
    });
    await db.$executeRawUnsafe(
      `UPDATE users SET is_superuser = 1, is_global_admin = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      superuserId
    );

    const user = (await db.$queryRawUnsafe<Array<{ id: string; name: string | null; email: string | null }>>(
      `SELECT id, name, email FROM users WHERE id = ? LIMIT 1`,
      superuserId
    ))[0];

    if (!user) return null;

    return {
      token: "local-disabled-auth",
      user,
      expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString(),
      authenticationDisabled: true
    };
  }

  const cookie = parseCookie(req.headers.get("cookie"));
  const token = cookie.get(SESSION_COOKIE);
  if (!token) return null;

  const row = (await db.$queryRawUnsafe<Array<{ user_id: string; expires_at: string }>>(
    `SELECT user_id, expires_at FROM user_sessions WHERE token = ? LIMIT 1`,
    token
  ))[0];

  if (!row) return null;

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await deleteSession(token);
    return null;
  }

  const user = (await db.$queryRawUnsafe<Array<{ id: string; name: string | null; email: string | null }>>(
    `SELECT id, name, email FROM users WHERE id = ? LIMIT 1`,
    row.user_id
  ))[0];

  if (!user) return null;

  return {
    token,
    user,
    expiresAt: row.expires_at,
    authenticationDisabled: false
  };
}

export function sessionCookieHeader(token: string, expiresAt: Date) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}`;
}

export function clearSessionCookieHeader() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
