import { randomBytes } from "crypto";
import type { SubtitleMode } from "@/lib/slide-media";
import { db } from "@/lib/db";
import { isLocalAccessControlDisabled } from "@/lib/security-flags";
import { parseTextBlocks, type TextBlock } from "@/lib/text-blocks";

export type ShowRole = "ADMIN" | "EDITOR" | "VIEWER";
export type SlideKind = "IMAGE" | "VIDEO" | "TEXT" | "REDIRECT";
export type TextLayoutKind = "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
export type BlendModeKind = "HARD" | "SOFT";

export type SlideRow = {
  id: string;
  slideshowId: string;
  order: number;
  type: SlideKind;
  originalFileName: string | null;
  customSubtitle: string | null;
  useFileNameSubtitle: number;
  subtitleMode: SubtitleMode | null;
  metadataTitle: string | null;
  youtubeId: string | null;
  youtubeUrl: string | null;
  posterUrl: string | null;
  textContent: string | null;
  textLayout: string | null;
  textHtml: string | null;
  textCss: string | null;
  textBlocks: string | null;
  redirectUrl: string | null;
  durationMs: number | null;
  transitionMs: number | null;
  cropX: number | null;
  cropY: number | null;
  cropZoom: number | null;
  cropApplied: number | null;
  assetOriginalFilename: string | null;
  assetOriginalUrl: string | null;
  assetLocal4kUrl: string | null;
  assetWebFhdUrl: string | null;
  assetThumb240Url: string | null;
  approvalStatus: string | null;
  uploadedBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
};

type TextTemplateRow = {
  id: string;
  userId: string;
  name: string;
  html: string;
  css: string | null;
  createdAt: string;
};

type TrackRow = {
  id: string;
  slideshowId: string;
  order: number;
  title: string | null;
  artist: string | null;
  originalFilename: string;
  originalUrl: string;
  local4kUrl: string | null;
  webFhdUrl: string | null;
  coverUrl: string | null;
  coverThumbUrl: string | null;
  approvalStatus: string | null;
  uploadedBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
};

let initialized = false;

export async function initStore() {
  if (initialized) return;

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT,
      email TEXT,
      is_superuser INTEGER NOT NULL DEFAULT 0,
      is_global_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS slideshows (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT,
      owner_id TEXT NOT NULL,
      seo_title TEXT,
      seo_description TEXT,
      og_image_url TEXT,
      seo_index INTEGER NOT NULL DEFAULT 0,
      downloads_enabled INTEGER NOT NULL DEFAULT 0,
      download_email_verification INTEGER NOT NULL DEFAULT 0,
      share_enabled INTEGER NOT NULL DEFAULT 0,
      audio_enabled INTEGER NOT NULL DEFAULT 0,
      subtitles_enabled INTEGER NOT NULL DEFAULT 1,
      public_enabled INTEGER NOT NULL DEFAULT 0,
      access_mode TEXT NOT NULL DEFAULT 'token',
      access_token TEXT,
      default_sort_mode TEXT NOT NULL DEFAULT 'NAME',
      manual_sort_touched INTEGER NOT NULL DEFAULT 0,
      default_slide_ms INTEGER NOT NULL DEFAULT 5000,
      transition_ms INTEGER NOT NULL DEFAULT 700,
      blend_mode TEXT NOT NULL DEFAULT 'HARD',
      loop_enabled INTEGER NOT NULL DEFAULT 1,
      subtitle_bg_color TEXT NOT NULL DEFAULT '#000000',
      subtitle_css TEXT,
      keyboard_enabled INTEGER NOT NULL DEFAULT 1,
      muted_by_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS slideshow_members (
      id TEXT PRIMARY KEY,
      slideshow_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'VIEWER',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(slideshow_id, user_id)
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS slides (
      id TEXT PRIMARY KEY,
      slideshow_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      type TEXT NOT NULL,
      original_file_name TEXT,
      custom_subtitle TEXT,
      use_file_name_subtitle INTEGER NOT NULL DEFAULT 1,
      subtitle_mode TEXT,
      metadata_title TEXT,
      youtube_id TEXT,
      youtube_url TEXT,
      poster_url TEXT,
      text_content TEXT,
      text_layout TEXT DEFAULT 'CENTER',
      text_html TEXT,
      text_css TEXT,
      redirect_url TEXT,
      duration_ms INTEGER,
      transition_ms INTEGER,
      crop_x REAL NOT NULL DEFAULT 0.5,
      crop_y REAL NOT NULL DEFAULT 0.5,
      crop_zoom REAL NOT NULL DEFAULT 1,
      crop_applied INTEGER NOT NULL DEFAULT 0,
      asset_original_filename TEXT,
      asset_original_url TEXT,
      asset_local4k_url TEXT,
      asset_webfhd_url TEXT,
      asset_thumb240_url TEXT,
      approval_status TEXT NOT NULL DEFAULT 'APPROVED',
      uploaded_by TEXT,
      approved_by TEXT,
      approved_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(slideshow_id, position)
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS slideshow_tracks (
      id TEXT PRIMARY KEY,
      slideshow_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      title TEXT,
      artist TEXT,
      original_filename TEXT NOT NULL,
      original_url TEXT NOT NULL,
      local4k_url TEXT,
      webfhd_url TEXT,
      cover_url TEXT,
      cover_thumb_url TEXT,
      approval_status TEXT NOT NULL DEFAULT 'APPROVED',
      uploaded_by TEXT,
      approved_by TEXT,
      approved_at TEXT,
      UNIQUE(slideshow_id, position)
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS show_access_logs (
      id TEXT PRIMARY KEY,
      slideshow_id TEXT NOT NULL,
      email TEXT,
      event_type TEXT NOT NULL,
      detail TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS user_auth (
      user_id TEXT PRIMARY KEY,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS text_templates (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      html TEXT NOT NULL,
      css TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Backward-compatible migrations for existing local DBs.
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN text_layout TEXT DEFAULT 'CENTER'`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN text_html TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN text_css TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN text_blocks TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN brand_logo_url TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN brand_html TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN brand_link_url TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN blend_mode TEXT NOT NULL DEFAULT 'HARD'`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN downloads_enabled INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN subtitles_enabled INTEGER NOT NULL DEFAULT 1`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN subtitle_css TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN blur_edges INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // already present
  }

  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN watermark_url TEXT`);
  } catch {
    // already present
  }

  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN watermark_x REAL NOT NULL DEFAULT 0.85`);
  } catch {
    // already present
  }

  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN watermark_y REAL NOT NULL DEFAULT 0.85`);
  } catch {
    // already present
  }

  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN watermark_scale REAL NOT NULL DEFAULT 0.18`);
  } catch {
    // already present
  }
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN watermark_opacity REAL NOT NULL DEFAULT 1`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN public_enabled INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN access_token TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'token'`);
  } catch {}
  try {
    await db.$executeRawUnsafe(
      `ALTER TABLE slideshows ADD COLUMN download_email_verification INTEGER NOT NULL DEFAULT 0`
    );
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN share_enabled INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshows ADD COLUMN audio_enabled INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE users ADD COLUMN is_superuser INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE users ADD COLUMN is_global_admin INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  for (const column of ["subtitle_mode", "metadata_title", "youtube_id", "youtube_url", "poster_url"]) {
    try {
      await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN ${column} TEXT`);
    } catch {
      // Already present.
    }
  }
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN asset_thumb240_url TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN crop_x REAL NOT NULL DEFAULT 0.5`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN crop_y REAL NOT NULL DEFAULT 0.5`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN crop_zoom REAL NOT NULL DEFAULT 1`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN crop_applied INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'APPROVED'`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN uploaded_by TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN approved_by TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slides ADD COLUMN approved_at TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshow_tracks ADD COLUMN artist TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshow_tracks ADD COLUMN cover_url TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshow_tracks ADD COLUMN cover_thumb_url TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshow_tracks ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'APPROVED'`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshow_tracks ADD COLUMN uploaded_by TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshow_tracks ADD COLUMN approved_by TEXT`);
  } catch {}
  try {
    await db.$executeRawUnsafe(`ALTER TABLE slideshow_tracks ADD COLUMN approved_at TEXT`);
  } catch {}
  // Audio tracks are stored once; keep all playback URLs aligned to original.
  await db.$executeRawUnsafe(
    `
      UPDATE slideshow_tracks
      SET
        local4k_url = original_url,
        webfhd_url = original_url
      WHERE
        original_url IS NOT NULL
        AND (
          local4k_url IS NULL
          OR webfhd_url IS NULL
          OR local4k_url != original_url
          OR webfhd_url != original_url
        )
    `
  );

  initialized = true;
}

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function newShowAccessToken() {
  return randomBytes(24).toString("base64url");
}

function asNumber(value: unknown, fallback = 0) {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "")
    .slice(0, 64);
}

export async function ensureUser(userId?: string) {
  await initStore();

  const resolvedUserId = userId?.trim() || "local-user";

  await db.$executeRawUnsafe(
    `INSERT OR IGNORE INTO users (id, name) VALUES (?, ?)`,
    resolvedUserId,
    resolvedUserId === "local-user" ? "Local User" : resolvedUserId
  );

  return { id: resolvedUserId };
}

export async function isSuperOrGlobalAdmin(userId: string) {
  await initStore();
  const row = (await db.$queryRawUnsafe<Array<{ is_superuser: number | bigint; is_global_admin: number | bigint }>>(
    `SELECT is_superuser, is_global_admin FROM users WHERE id = ? LIMIT 1`,
    userId
  ))[0];

  return (
    Number((row?.is_superuser as number | bigint | undefined) || 0) === 1 ||
    Number((row?.is_global_admin as number | bigint | undefined) || 0) === 1
  );
}

export async function listUsers() {
  await initStore();

  return db.$queryRawUnsafe<Array<{ id: string; name: string | null; email: string | null }>>(
    `SELECT id, name, email FROM users ORDER BY COALESCE(name, id) ASC`
  );
}

export async function createUserProfile(input: { id: string; name?: string; email?: string }) {
  await initStore();

  const userId = input.id.trim();
  if (!userId) {
    throw new Error("user id is required");
  }

  await db.$executeRawUnsafe(
    `
      INSERT INTO users (id, name, email)
      VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        email = excluded.email,
        updated_at = CURRENT_TIMESTAMP
    `,
    userId,
    input.name?.trim() || null,
    input.email?.trim() || null
  );

  const row = (await db.$queryRawUnsafe<Array<{ id: string; name: string | null; email: string | null }>>(
    `SELECT id, name, email FROM users WHERE id = ? LIMIT 1`,
    userId
  ))[0];

  return row;
}

export async function createUniqueSlug(baseValue: string) {
  await initStore();

  const base = slugify(baseValue) || "show";

  for (let i = 0; i < 100; i += 1) {
    const next = i === 0 ? base : `${base}-${i + 1}`;

    const existing = (await db.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM slideshows WHERE slug = ? LIMIT 1`,
      next
    ))[0];

    if (!existing) return next;
  }

  return `${base}-${Date.now()}`;
}

export async function listShowsForUser(userId: string) {
  await initStore();

  if (isLocalAccessControlDisabled()) {
    return db.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `
        SELECT
          s.id,
          s.slug,
          s.title,
          s.description,
          s.seo_index as seoIndex,
          s.updated_at as updatedAt,
          (SELECT COUNT(*) FROM slides sl WHERE sl.slideshow_id = s.id) as slidesCount,
          (SELECT COUNT(*) FROM slideshow_tracks st WHERE st.slideshow_id = s.id) as tracksCount
        FROM slideshows s
        ORDER BY s.updated_at DESC
      `
    );
  }

  const elevated = (await db.$queryRawUnsafe<Array<{ is_superuser: number | bigint; is_global_admin: number | bigint }>>(
    `SELECT is_superuser, is_global_admin FROM users WHERE id = ? LIMIT 1`,
    userId
  ))[0];

  const isSuperOrGlobal =
    Number((elevated?.is_superuser as number | bigint | undefined) || 0) === 1 ||
    Number((elevated?.is_global_admin as number | bigint | undefined) || 0) === 1;

  if (isSuperOrGlobal) {
    return db.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `
        SELECT
          s.id,
          s.slug,
          s.title,
          s.description,
          s.seo_index as seoIndex,
          s.updated_at as updatedAt,
          (SELECT COUNT(*) FROM slides sl WHERE sl.slideshow_id = s.id) as slidesCount,
          (SELECT COUNT(*) FROM slideshow_tracks st WHERE st.slideshow_id = s.id) as tracksCount
        FROM slideshows s
        ORDER BY s.updated_at DESC
      `
    );
  }

  return db.$queryRawUnsafe<Array<Record<string, unknown>>>(
    `
      SELECT
        s.id,
        s.slug,
        s.title,
        s.description,
        s.seo_index as seoIndex,
        s.updated_at as updatedAt,
        (SELECT COUNT(*) FROM slides sl WHERE sl.slideshow_id = s.id) as slidesCount,
        (SELECT COUNT(*) FROM slideshow_tracks st WHERE st.slideshow_id = s.id) as tracksCount
      FROM slideshows s
      LEFT JOIN slideshow_members sm ON sm.slideshow_id = s.id
      WHERE s.owner_id = ? OR sm.user_id = ?
      GROUP BY s.id
      ORDER BY s.updated_at DESC
    `,
    userId,
    userId
  );
}

export async function createShow(input: {
  userId: string;
  title: string;
  description?: string;
}) {
  await initStore();

  const id = uid();
  const slug = await createUniqueSlug(input.title);

  await db.$executeRawUnsafe(
    `
      INSERT INTO slideshows (
        id, slug, title, description, owner_id, seo_title, seo_description, access_token
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    id,
    slug,
    input.title,
    input.description || null,
    input.userId,
    input.title,
    input.description || null,
    newShowAccessToken()
  );

  const row = (await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
    `SELECT * FROM slideshows WHERE id = ? LIMIT 1`,
    id
  ))[0];

  return row;
}

export async function canAccessShow(showId: string, userId: string, needEdit = false) {
  await initStore();

  if (isLocalAccessControlDisabled()) {
    return true;
  }

  const elevated = (await db.$queryRawUnsafe<Array<{ is_superuser: number | bigint; is_global_admin: number | bigint }>>(
    `SELECT is_superuser, is_global_admin FROM users WHERE id = ? LIMIT 1`,
    userId
  ))[0];
  const isSuperOrGlobal =
    Number((elevated?.is_superuser as number | bigint | undefined) || 0) === 1 ||
    Number((elevated?.is_global_admin as number | bigint | undefined) || 0) === 1;
  if (isSuperOrGlobal) return true;

  const row = (await db.$queryRawUnsafe<Array<{ owner_id: string; member_role: ShowRole | null }>>(
    `
      SELECT s.owner_id, sm.role as member_role
      FROM slideshows s
      LEFT JOIN slideshow_members sm ON sm.slideshow_id = s.id AND sm.user_id = ?
      WHERE s.id = ?
      LIMIT 1
    `,
    userId,
    showId
  ))[0];

  if (!row) return false;
  if (row.owner_id === userId) return true;
  if (!row.member_role) return false;
  if (!needEdit) return true;

  return row.member_role === "EDITOR" || row.member_role === "ADMIN";
}

export async function canManageShow(showId: string, userId: string) {
  await initStore();

  if (isLocalAccessControlDisabled()) return true;

  const elevated = (await db.$queryRawUnsafe<Array<{ is_superuser: number | bigint; is_global_admin: number | bigint }>>(
    `SELECT is_superuser, is_global_admin FROM users WHERE id = ? LIMIT 1`,
    userId
  ))[0];
  const isSuperOrGlobal =
    Number((elevated?.is_superuser as number | bigint | undefined) || 0) === 1 ||
    Number((elevated?.is_global_admin as number | bigint | undefined) || 0) === 1;
  if (isSuperOrGlobal) return true;

  const row = (await db.$queryRawUnsafe<Array<{ owner_id: string; member_role: ShowRole | null }>>(
    `
      SELECT s.owner_id, sm.role as member_role
      FROM slideshows s
      LEFT JOIN slideshow_members sm ON sm.slideshow_id = s.id AND sm.user_id = ?
      WHERE s.id = ?
      LIMIT 1
    `,
    userId,
    showId
  ))[0];
  if (!row) return false;
  if (row.owner_id === userId) return true;
  return row.member_role === "ADMIN";
}

export async function listPendingUploads(showId: string) {
  await initStore();

  const slides = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
    `
      SELECT id, 'slide' as kind, type, original_file_name as originalFileName, uploaded_by as uploadedBy, created_at as createdAt, approval_status as approvalStatus
      FROM slides
      WHERE slideshow_id = ? AND approval_status = 'PENDING'
      ORDER BY created_at DESC
    `,
    showId
  );

  const tracks = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
    `
      SELECT id, 'track' as kind, 'AUDIO' as type, original_filename as originalFileName, uploaded_by as uploadedBy, NULL as createdAt, approval_status as approvalStatus
      FROM slideshow_tracks
      WHERE slideshow_id = ? AND approval_status = 'PENDING'
      ORDER BY position DESC
    `,
    showId
  );

  return [...slides, ...tracks];
}

export async function setSlideApproval(
  slideId: string,
  input: { status: "PENDING" | "APPROVED" | "REJECTED"; approvedBy?: string | null }
) {
  await initStore();

  await db.$executeRawUnsafe(
    `
      UPDATE slides
      SET approval_status = ?, approved_by = ?, approved_at = ?
      WHERE id = ?
    `,
    input.status,
    input.approvedBy || null,
    input.status === "APPROVED" || input.status === "REJECTED" ? new Date().toISOString() : null,
    slideId
  );

  return getSlideById(slideId);
}

export async function setTrackApproval(
  trackId: string,
  input: { status: "PENDING" | "APPROVED" | "REJECTED"; approvedBy?: string | null }
) {
  await initStore();

  await db.$executeRawUnsafe(
    `
      UPDATE slideshow_tracks
      SET approval_status = ?, approved_by = ?, approved_at = ?
      WHERE id = ?
    `,
    input.status,
    input.approvedBy || null,
    input.status === "APPROVED" || input.status === "REJECTED" ? new Date().toISOString() : null,
    trackId
  );

  return getTrackById(trackId);
}

function mapSlide(row: SlideRow) {
  const layout = row.textLayout;
  const normalizedLayout: TextLayoutKind =
    layout === "SPLIT" || layout === "LOWER_THIRD" || layout === "CUSTOM" ? layout : "CENTER";

  return {
    id: row.id,
    order: Number(row.order),
    type: row.type,
    originalFileName: row.originalFileName,
    customSubtitle: row.customSubtitle,
    useFileNameSubtitle: Boolean(row.useFileNameSubtitle),
    subtitleMode: row.subtitleMode,
    metadataTitle: row.metadataTitle,
    youtubeId: row.youtubeId,
    youtubeUrl: row.youtubeUrl,
    posterUrl: row.posterUrl,
    textContent: row.textContent,
    textLayout: normalizedLayout,
    textHtml: row.textHtml,
    textCss: row.textCss,
    textBlocks: parseTextBlocks(row.textBlocks),
    redirectUrl: row.redirectUrl,
    durationMs: row.durationMs ? Number(row.durationMs) : null,
    transitionMs: row.transitionMs ? Number(row.transitionMs) : null,
    cropX: Math.min(1, Math.max(0, Number(row.cropX ?? 0.5))),
    cropY: Math.min(1, Math.max(0, Number(row.cropY ?? 0.5))),
    cropZoom: Math.min(4, Math.max(1, Number(row.cropZoom ?? 1))),
    cropApplied: Boolean(row.cropApplied),
    approvalStatus: row.approvalStatus || "APPROVED",
    uploadedBy: row.uploadedBy || null,
    approvedBy: row.approvedBy || null,
    approvedAt: row.approvedAt || null,
    asset: row.assetOriginalUrl
      ? {
          originalFilename: row.assetOriginalFilename || row.originalFileName || "asset",
          originalUrl: row.assetOriginalUrl,
          local4kUrl: row.assetLocal4kUrl,
          webFhdUrl: row.assetWebFhdUrl,
          thumb240Url: row.assetThumb240Url
        }
      : null
  };
}

function mapTrack(row: TrackRow) {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    asset: {
      originalFilename: row.originalFilename,
      originalUrl: row.originalUrl,
      local4kUrl: row.local4kUrl,
      webFhdUrl: row.webFhdUrl,
      coverUrl: row.coverUrl,
      coverThumbUrl: row.coverThumbUrl
    },
    approvalStatus: row.approvalStatus || "APPROVED",
    uploadedBy: row.uploadedBy || null,
    approvedBy: row.approvedBy || null,
    approvedAt: row.approvedAt || null
  };
}

export async function listShowMembers(showId: string) {
  await initStore();

  const owner = (await db.$queryRawUnsafe<Array<{ id: string; name: string | null; email: string | null }>>(
    `
      SELECT u.id, u.name, u.email
      FROM slideshows s
      LEFT JOIN users u ON u.id = s.owner_id
      WHERE s.id = ?
      LIMIT 1
    `,
    showId
  ))[0];

  const members = await db.$queryRawUnsafe<Array<{ id: string; name: string | null; email: string | null; role: ShowRole }>>(
    `
      SELECT u.id, u.name, u.email, sm.role as role
      FROM slideshow_members sm
      LEFT JOIN users u ON u.id = sm.user_id
      WHERE sm.slideshow_id = ?
      ORDER BY sm.role DESC, COALESCE(u.name, u.id) ASC
    `,
    showId
  );

  const merged = [
    ...(owner
      ? [
          {
            id: owner.id,
            name: owner.name,
            email: owner.email,
            role: "ADMIN" as ShowRole
          }
        ]
      : []),
    ...members.filter((member) => member.id !== owner?.id)
  ];

  return merged;
}

export async function upsertShowMember(showId: string, userId: string, role: ShowRole) {
  await initStore();

  await ensureUser(userId);

  await db.$executeRawUnsafe(
    `
      INSERT INTO slideshow_members (id, slideshow_id, user_id, role)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(slideshow_id, user_id) DO UPDATE SET role = excluded.role
    `,
    uid(),
    showId,
    userId,
    role
  );

  return listShowMembers(showId);
}

export async function removeShowMember(showId: string, userId: string) {
  await initStore();

  const owner = (await db.$queryRawUnsafe<Array<{ owner_id: string }>>(
    `SELECT owner_id FROM slideshows WHERE id = ? LIMIT 1`,
    showId
  ))[0];

  if (owner?.owner_id === userId) {
    throw new Error("owner cannot be removed from own show");
  }

  await db.$executeRawUnsafe(
    `DELETE FROM slideshow_members WHERE slideshow_id = ? AND user_id = ?`,
    showId,
    userId
  );

  return listShowMembers(showId);
}

export async function getShowById(showId: string) {
  await initStore();

  const show = (await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
    `SELECT * FROM slideshows WHERE id = ? LIMIT 1`,
    showId
  ))[0];

  if (!show) return null;

  const slides = await db.$queryRawUnsafe<Array<SlideRow>>(
    `
      SELECT
        id,
        slideshow_id as slideshowId,
        position as "order",
        type,
        original_file_name as originalFileName,
        custom_subtitle as customSubtitle,
        use_file_name_subtitle as useFileNameSubtitle,
        subtitle_mode as subtitleMode,
        metadata_title as metadataTitle,
        youtube_id as "youtubeId",
        youtube_url as "youtubeUrl",
        poster_url as posterUrl,
        text_content as textContent,
        text_layout as textLayout,
        text_html as textHtml,
        text_css as textCss,
        text_blocks as textBlocks,
        redirect_url as redirectUrl,
        duration_ms as durationMs,
        transition_ms as transitionMs,
        crop_x as cropX,
        crop_y as cropY,
        crop_zoom as cropZoom,
        crop_applied as cropApplied,
        approval_status as approvalStatus,
        uploaded_by as uploadedBy,
        approved_by as approvedBy,
        approved_at as approvedAt,
        asset_original_filename as assetOriginalFilename,
        asset_original_url as assetOriginalUrl,
        asset_local4k_url as assetLocal4kUrl,
        asset_webfhd_url as assetWebFhdUrl,
        asset_thumb240_url as assetThumb240Url,
        created_at as createdAt
      FROM slides
      WHERE slideshow_id = ?
      ORDER BY position ASC
    `,
    showId
  );

  const tracks = await db.$queryRawUnsafe<Array<TrackRow>>(
    `
      SELECT
        id,
        slideshow_id as slideshowId,
        position as "order",
        title,
        artist,
        original_filename as originalFilename,
        original_url as originalUrl,
        local4k_url as local4kUrl,
        webfhd_url as webFhdUrl,
        cover_url as coverUrl,
        cover_thumb_url as coverThumbUrl,
        approval_status as approvalStatus,
        uploaded_by as uploadedBy,
        approved_by as approvedBy,
        approved_at as approvedAt
      FROM slideshow_tracks
      WHERE slideshow_id = ?
      ORDER BY position ASC
    `,
    showId
  );

  const members: Array<{ id: string; name: string | null; email: string | null; role: ShowRole }> = [];

  if (!show.access_token) {
    const token = newShowAccessToken();
    await db.$executeRawUnsafe(`UPDATE slideshows SET access_token = ? WHERE id = ?`, token, showId);
    (show as Record<string, unknown>).access_token = token;
  }

  return {
    id: String(show.id),
    slug: String(show.slug),
    title: String(show.title),
    description: (show.description as string | null) ?? null,
    seoTitle: (show.seo_title as string | null) ?? null,
    seoDescription: (show.seo_description as string | null) ?? null,
    ogImageUrl: (show.og_image_url as string | null) ?? null,
    brandLogoUrl: (show.brand_logo_url as string | null) ?? null,
    brandHtml: (show.brand_html as string | null) ?? null,
    brandLinkUrl: (show.brand_link_url as string | null) ?? null,
    seoIndex: Boolean(show.seo_index),
    downloadsEnabled: Boolean(show.downloads_enabled),
    downloadEmailVerification: Boolean(show.download_email_verification),
    shareEnabled: Boolean(show.share_enabled),
    audioEnabled: Boolean(show.audio_enabled),
    subtitlesEnabled: Boolean(show.subtitles_enabled),
    publicEnabled: Boolean(show.public_enabled),
    accessMode: ((): "public" | "token" | "token_email" => {
      const raw = show.access_mode;
      if (raw === "public" || raw === "token" || raw === "token_email") return raw;
      return show.public_enabled ? "public" : "token_email";
    })(),
    accessToken: (show.access_token as string | null) ?? null,
    defaultSlideMs: Number(show.default_slide_ms),
    transitionMs: Number(show.transition_ms),
    blendMode: ((show.blend_mode as string) === "SOFT" ? "SOFT" : "HARD") as BlendModeKind,
    loopEnabled: Boolean(show.loop_enabled),
    subtitleBgColor: String(show.subtitle_bg_color),
    subtitleCss: (show.subtitle_css as string | null) ?? null,
    blurEdges: Boolean(show.blur_edges),
    watermarkUrl: (show.watermark_url as string | null) ?? null,
    watermarkX: Math.min(1, Math.max(0, Number(show.watermark_x ?? 0.85))),
    watermarkY: Math.min(1, Math.max(0, Number(show.watermark_y ?? 0.85))),
    watermarkOpacity: Number(show.watermark_opacity ?? 1),
    watermarkScale: Math.min(0.6, Math.max(0.05, Number(show.watermark_scale ?? 0.18))),
    keyboardEnabled: Boolean(show.keyboard_enabled),
    mutedByDefault: Boolean(show.muted_by_default),
    slides: slides.map(mapSlide),
    tracks: tracks.map(mapTrack),
    members
  };
}

export async function getShowBySlug(slug: string) {
  await initStore();

  const row = (await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM slideshows WHERE slug = ? LIMIT 1`,
    slug
  ))[0];

  if (!row) return null;
  return getShowById(row.id);
}

export async function getPublicShowBySlug(slug: string) {
  const show = await getShowBySlug(slug);
  if (!show) return null;

  return {
    ...show,
    slides: show.slides.filter((item) => (item.approvalStatus || "APPROVED") === "APPROVED"),
    tracks: show.tracks.filter((item) => (item.approvalStatus || "APPROVED") === "APPROVED")
  };
}

export async function updateShow(
  showId: string,
  patch: Partial<{
    title: string;
    description: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    ogImageUrl: string | null;
    brandLogoUrl: string | null;
    brandHtml: string | null;
    brandLinkUrl: string | null;
    seoIndex: boolean;
    downloadsEnabled: boolean;
    downloadEmailVerification: boolean;
    shareEnabled: boolean;
    audioEnabled: boolean;
    subtitlesEnabled: boolean;
    publicEnabled: boolean;
    accessMode: "public" | "token" | "token_email";
    accessToken: string | null;
    defaultSlideMs: number;
    transitionMs: number;
    blendMode: BlendModeKind;
    loopEnabled: boolean;
    subtitleBgColor: string;
    subtitleCss: string | null;
    blurEdges: boolean;
    watermarkUrl: string | null;
    watermarkX: number;
    watermarkY: number;
    watermarkScale: number;
    watermarkOpacity: number;
    keyboardEnabled: boolean;
    mutedByDefault: boolean;
    slug: string;
  }>
) {
  await initStore();

  const assignments: string[] = [];
  const values: unknown[] = [];

  const map: Array<[keyof typeof patch, string, (v: unknown) => unknown]> = [
    ["title", "title", (v) => String(v)],
    ["description", "description", (v) => v],
    ["seoTitle", "seo_title", (v) => v],
    ["seoDescription", "seo_description", (v) => v],
    ["ogImageUrl", "og_image_url", (v) => v],
    ["brandLogoUrl", "brand_logo_url", (v) => v],
    ["brandHtml", "brand_html", (v) => v],
    ["brandLinkUrl", "brand_link_url", (v) => v],
    ["seoIndex", "seo_index", (v) => (v ? 1 : 0)],
    ["downloadsEnabled", "downloads_enabled", (v) => (v ? 1 : 0)],
    ["downloadEmailVerification", "download_email_verification", (v) => (v ? 1 : 0)],
    ["shareEnabled", "share_enabled", (v) => (v ? 1 : 0)],
    ["audioEnabled", "audio_enabled", (v) => (v ? 1 : 0)],
    ["subtitlesEnabled", "subtitles_enabled", (v) => (v ? 1 : 0)],
    ["publicEnabled", "public_enabled", (v) => (v ? 1 : 0)],
    [
      "accessMode",
      "access_mode",
      (v) => (v === "public" || v === "token" || v === "token_email" ? v : "token")
    ],
    [
      "accessToken",
      "access_token",
      (v) => {
        if (v === null || v === undefined) return null;
        const token = String(v).trim();
        return token || null;
      }
    ],
    ["defaultSlideMs", "default_slide_ms", (v) => Math.max(1000, Number(v))],
    ["transitionMs", "transition_ms", (v) => Math.max(100, Number(v))],
    ["blendMode", "blend_mode", (v) => (v === "SOFT" ? "SOFT" : "HARD")],
    ["loopEnabled", "loop_enabled", (v) => (v ? 1 : 0)],
    ["subtitleBgColor", "subtitle_bg_color", (v) => String(v)],
    ["subtitleCss", "subtitle_css", (v) => v],
    ["blurEdges", "blur_edges", (v) => (v ? 1 : 0)],
    ["watermarkUrl", "watermark_url", (v) => v],
    ["watermarkX", "watermark_x", (v) => Math.min(1, Math.max(0, Number(v)))],
    ["watermarkY", "watermark_y", (v) => Math.min(1, Math.max(0, Number(v)))],
    ["watermarkOpacity", "watermark_opacity", (v) => typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1],
    ["watermarkScale", "watermark_scale", (v) => Math.min(0.6, Math.max(0.05, Number(v)))],
    ["keyboardEnabled", "keyboard_enabled", (v) => (v ? 1 : 0)],
    ["mutedByDefault", "muted_by_default", (v) => (v ? 1 : 0)],
    ["slug", "slug", (v) => slugify(String(v))]
  ];

  // Keep accessMode ↔ publicEnabled in sync when either side changes.
  const synced = { ...patch };
  if (synced.accessMode !== undefined && synced.publicEnabled === undefined) {
    synced.publicEnabled = synced.accessMode === "public";
  } else if (synced.publicEnabled !== undefined && synced.accessMode === undefined) {
    synced.accessMode = synced.publicEnabled ? "public" : "token";
  }
  // SEO indexing is only meaningful for public shows.
  if (synced.accessMode !== undefined && synced.accessMode !== "public") {
    synced.seoIndex = false;
  } else if (synced.seoIndex === true) {
    const mode =
      synced.accessMode ??
      (synced.publicEnabled === true
        ? "public"
        : synced.publicEnabled === false
          ? "token"
          : undefined);
    if (mode && mode !== "public") {
      synced.seoIndex = false;
    }
  }

  for (const [source, target, cast] of map) {
    if (synced[source] !== undefined) {
      assignments.push(`${target} = ?`);
      values.push(cast(synced[source]));
    }
  }

  if (!assignments.length) {
    return getShowById(showId);
  }

  assignments.push(`updated_at = CURRENT_TIMESTAMP`);

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET ${assignments.join(", ")} WHERE id = ?`,
    ...values,
    showId
  );

  if (synced.defaultSlideMs !== undefined) {
    await db.$executeRawUnsafe(
      `UPDATE slides SET duration_ms = NULL WHERE slideshow_id = ? AND duration_ms IS NOT NULL`,
      showId
    );
  }

  if (synced.transitionMs !== undefined) {
    await db.$executeRawUnsafe(
      `UPDATE slides SET transition_ms = NULL WHERE slideshow_id = ? AND transition_ms IS NOT NULL`,
      showId
    );
  }

  return getShowById(showId);
}

export async function rotateShowAccessToken(showId: string) {
  await initStore();
  const token = newShowAccessToken();
  await db.$executeRawUnsafe(
    `UPDATE slideshows SET access_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    token,
    showId
  );
  const show = await getShowById(showId);
  return {
    token,
    show
  };
}

/** Restore or manually set an access token (e.g. after accidental rotation). */
export async function setShowAccessToken(showId: string, token: string) {
  await initStore();
  const next = token.trim();
  if (!next) throw new Error("Access token required");
  if (next.length > 200) throw new Error("Access token too long");
  await db.$executeRawUnsafe(
    `UPDATE slideshows SET access_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    next,
    showId
  );
  const show = await getShowById(showId);
  return { token: next, show };
}

export async function logShowAccessEvent(input: {
  showId: string;
  email?: string | null;
  eventType: "SHOW_OPEN" | "DOWNLOAD";
  detail?: string | null;
}) {
  await initStore();
  try {
    await db.$executeRawUnsafe(
      `
        INSERT INTO show_access_logs (id, slideshow_id, email, event_type, detail)
        VALUES (?, ?, ?, ?, ?)
      `,
      uid(),
      input.showId,
      input.email?.trim().toLowerCase() || null,
      input.eventType,
      input.detail || null
    );
  } catch {
    // Access logging is optional; failed inserts must not break page rendering.
  }
}

export async function listShowAccessLogs(showId: string, limit = 200) {
  await initStore();
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200));

  return db.$queryRawUnsafe<Array<{
    id: string;
    slideshow_id: string;
    email: string | null;
    event_type: string;
    detail: string | null;
    created_at: string;
  }>>(
    `
      SELECT id, slideshow_id, email, event_type, detail, created_at
      FROM show_access_logs
      WHERE slideshow_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `,
    showId,
    safeLimit
  );
}

export async function clearShowAccessLogs(showId: string) {
  await initStore();
  await db.$executeRawUnsafe(
    `DELETE FROM show_access_logs WHERE slideshow_id = ?`,
    showId
  );
}

export async function deleteShow(showId: string) {
  await initStore();

  await db.$executeRawUnsafe(`DELETE FROM slides WHERE slideshow_id = ?`, showId);
  await db.$executeRawUnsafe(`DELETE FROM slideshow_tracks WHERE slideshow_id = ?`, showId);
  await db.$executeRawUnsafe(`DELETE FROM slideshow_members WHERE slideshow_id = ?`, showId);
  await db.$executeRawUnsafe(`DELETE FROM slideshows WHERE id = ?`, showId);

  return { ok: true };
}

export async function createSlide(
  showId: string,
  input: {
    type?: SlideKind;
    originalFileName?: string;
    customSubtitle?: string;
    useFileNameSubtitle?: boolean;
    subtitleMode?: SubtitleMode;
    metadataTitle?: string | null;
    youtubeId?: string;
    youtubeUrl?: string;
    posterUrl?: string | null;
    textContent?: string;
    textLayout?: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM";
    textHtml?: string;
    textCss?: string;
    textBlocks?: TextBlock[];
    redirectUrl?: string;
    durationMs?: number;
    transitionMs?: number;
    approvalStatus?: "PENDING" | "APPROVED" | "REJECTED";
    uploadedBy?: string | null;
    approvedBy?: string | null;
    approvedAt?: string | null;
    asset?: {
      originalFilename: string;
      originalUrl: string;
      local4kUrl?: string;
      webFhdUrl?: string;
      thumb240Url?: string;
    };
  }
) {
  await initStore();

  const row = (await db.$queryRawUnsafe<Array<{ maxPos: number | null }>>(
    `SELECT MAX(position) as maxPos FROM slides WHERE slideshow_id = ?`,
    showId
  ))[0];

  const id = uid();
  const nextPosition = asNumber(row?.maxPos, -1) + 1;

  await db.$executeRawUnsafe(
    `
      INSERT INTO slides (
        id, slideshow_id, position, type, original_file_name, custom_subtitle,
        use_file_name_subtitle, text_content, text_layout, text_html, text_css, text_blocks, redirect_url, duration_ms,
        transition_ms, approval_status, uploaded_by, approved_by, approved_at,
        asset_original_filename, asset_original_url,
        asset_local4k_url, asset_webfhd_url, asset_thumb240_url, subtitle_mode, metadata_title, youtube_id, youtube_url, poster_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    id,
    showId,
    nextPosition,
    input.type || "IMAGE",
    input.originalFileName || null,
    input.customSubtitle || null,
    input.useFileNameSubtitle === false ? 0 : 1,
    input.textContent || null,
    input.textLayout || "CENTER",
    input.textHtml || null,
    input.textCss || null,
    input.textBlocks ? JSON.stringify(input.textBlocks) : null,
    input.redirectUrl || null,
    input.durationMs || null,
    input.transitionMs || null,
    input.approvalStatus || "APPROVED",
    input.uploadedBy || null,
    input.approvedBy || null,
    input.approvedAt || null,
    input.asset?.originalFilename || null,
    input.asset?.originalUrl || null,
    input.asset?.local4kUrl || null,
    input.asset?.webFhdUrl || null,
    input.asset?.thumb240Url || null,
    input.subtitleMode ?? null,
    input.metadataTitle ?? null,
    input.youtubeId ?? null,
    input.youtubeUrl ?? null,
    input.posterUrl ?? null
  );

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    showId
  );

  return getSlideById(id);
}

export async function createTrack(
  showId: string,
  input: {
    title?: string;
    artist?: string;
    originalFilename: string;
    originalUrl: string;
    local4kUrl?: string;
    webFhdUrl?: string;
    coverUrl?: string | null;
    coverThumbUrl?: string | null;
    approvalStatus?: "PENDING" | "APPROVED" | "REJECTED";
    uploadedBy?: string | null;
    approvedBy?: string | null;
    approvedAt?: string | null;
  }
) {
  await initStore();
  const normalizedPlaybackUrl = input.originalUrl;

  const row = (await db.$queryRawUnsafe<Array<{ maxPos: number | null }>>(
    `SELECT MAX(position) as maxPos FROM slideshow_tracks WHERE slideshow_id = ?`,
    showId
  ))[0];

  const id = uid();
  const nextPosition = asNumber(row?.maxPos, -1) + 1;

  await db.$executeRawUnsafe(
    `
      INSERT INTO slideshow_tracks (
        id, slideshow_id, position, title, artist, original_filename, original_url, local4k_url, webfhd_url, cover_url, cover_thumb_url,
        approval_status, uploaded_by, approved_by, approved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    id,
    showId,
    nextPosition,
    input.title || null,
    input.artist || null,
    input.originalFilename,
    input.originalUrl,
    normalizedPlaybackUrl,
    normalizedPlaybackUrl,
    input.coverUrl || null,
    input.coverThumbUrl || null,
    input.approvalStatus || "APPROVED",
    input.uploadedBy || null,
    input.approvedBy || null,
    input.approvedAt || null
  );

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    showId
  );

  return {
    id,
    title: input.title || null,
    artist: input.artist || null,
    asset: {
      originalFilename: input.originalFilename,
      originalUrl: input.originalUrl,
      local4kUrl: normalizedPlaybackUrl,
      webFhdUrl: normalizedPlaybackUrl,
      coverUrl: input.coverUrl || null,
      coverThumbUrl: input.coverThumbUrl || null
    },
    approvalStatus: input.approvalStatus || "APPROVED",
    uploadedBy: input.uploadedBy || null,
    approvedBy: input.approvedBy || null,
    approvedAt: input.approvedAt || null
  };
}

export async function getSlideById(slideId: string) {
  await initStore();

  const row = (await db.$queryRawUnsafe<Array<SlideRow>>(
    `
      SELECT
        id,
        slideshow_id as slideshowId,
        position as "order",
        type,
        original_file_name as originalFileName,
        custom_subtitle as customSubtitle,
        use_file_name_subtitle as useFileNameSubtitle,
        subtitle_mode as subtitleMode,
        metadata_title as metadataTitle,
        youtube_id as "youtubeId",
        youtube_url as "youtubeUrl",
        poster_url as posterUrl,
        text_content as textContent,
        text_layout as textLayout,
        text_html as textHtml,
        text_css as textCss,
        text_blocks as textBlocks,
        redirect_url as redirectUrl,
        duration_ms as durationMs,
        transition_ms as transitionMs,
        crop_x as cropX,
        crop_y as cropY,
        crop_zoom as cropZoom,
        crop_applied as cropApplied,
        approval_status as approvalStatus,
        uploaded_by as uploadedBy,
        approved_by as approvedBy,
        approved_at as approvedAt,
        asset_original_filename as assetOriginalFilename,
        asset_original_url as assetOriginalUrl,
        asset_local4k_url as assetLocal4kUrl,
        asset_webfhd_url as assetWebFhdUrl,
        asset_thumb240_url as assetThumb240Url,
        created_at as createdAt
      FROM slides
      WHERE id = ?
      LIMIT 1
    `,
    slideId
  ))[0];

  if (!row) return null;

  return {
    ...mapSlide(row),
    slideshowId: row.slideshowId
  };
}

export async function getTrackById(trackId: string) {
  await initStore();

  const row = (await db.$queryRawUnsafe<Array<{
    id: string;
    slideshow_id: string;
    position: number | bigint;
    title: string | null;
    original_filename: string;
    approval_status: string | null;
    uploaded_by: string | null;
    approved_by: string | null;
    approved_at: string | null;
  }>>(
    `
      SELECT id, slideshow_id, position, title, original_filename, approval_status, uploaded_by, approved_by, approved_at
      FROM slideshow_tracks
      WHERE id = ?
      LIMIT 1
    `,
    trackId
  ))[0];

  if (!row) return null;

  return {
    id: row.id,
    slideshowId: row.slideshow_id,
    order: asNumber(row.position),
    title: row.title,
    originalFilename: row.original_filename,
    approvalStatus: row.approval_status || "APPROVED",
    uploadedBy: row.uploaded_by || null,
    approvedBy: row.approved_by || null,
    approvedAt: row.approved_at || null
  };
}

export async function updateSlide(
  slideId: string,
  patch: Partial<{
    customSubtitle: string | null;
    useFileNameSubtitle: boolean;
    subtitleMode: SubtitleMode;
    metadataTitle: string | null;
    youtubeId: string;
    youtubeUrl: string;
    posterUrl: string | null;
    textContent: string | null;
    textLayout: "CENTER" | "SPLIT" | "LOWER_THIRD" | "CUSTOM" | null;
    textHtml: string | null;
    textCss: string | null;
    textBlocks: TextBlock[] | null;
    redirectUrl: string | null;
    durationMs: number | null;
    transitionMs: number | null;
    order: number;
    assetLocal4kUrl: string | null;
    assetWebFhdUrl: string | null;
    assetThumb240Url: string | null;
  }>,
  expectedYouTubeId?: string
) {
  await initStore();

  const assignments: string[] = [];
  const values: unknown[] = [];

  const map: Array<[keyof typeof patch, string, (v: unknown) => unknown]> = [
    ["customSubtitle", "custom_subtitle", (v) => v],
    ["useFileNameSubtitle", "use_file_name_subtitle", (v) => (v ? 1 : 0)],
    ["subtitleMode", "subtitle_mode", (v) => v],
    ["metadataTitle", "metadata_title", (v) => v],
    ["youtubeId", "youtube_id", (v) => v],
    ["youtubeUrl", "youtube_url", (v) => v],
    ["posterUrl", "poster_url", (v) => v],
    ["textContent", "text_content", (v) => v],
    ["textLayout", "text_layout", (v) => v],
    ["textHtml", "text_html", (v) => v],
    ["textCss", "text_css", (v) => v],
    ["textBlocks", "text_blocks", (v) => (v == null ? null : JSON.stringify(v))],
    ["redirectUrl", "redirect_url", (v) => v],
    ["durationMs", "duration_ms", (v) => (v === null ? null : Math.max(1000, Number(v)))],
    ["transitionMs", "transition_ms", (v) => (v === null ? null : Math.max(100, Number(v)))],
    ["order", "position", (v) => Math.max(0, Number(v))],
    ["assetLocal4kUrl", "asset_local4k_url", (v) => v],
    ["assetWebFhdUrl", "asset_webfhd_url", (v) => v],
    ["assetThumb240Url", "asset_thumb240_url", (v) => v]
  ];

  for (const [source, target, cast] of map) {
    if (patch[source] !== undefined) {
      assignments.push(`${target} = ?`);
      values.push(cast(patch[source]));
    }
  }

  if (!assignments.length) {
    return getSlideById(slideId);
  }

  const updated = await db.$executeRawUnsafe(
    `UPDATE slides SET ${assignments.join(", ")} WHERE id = ?${expectedYouTubeId ? " AND youtube_id = ?" : ""}`,
    ...values,
    slideId,
    ...(expectedYouTubeId ? [expectedYouTubeId] : [])
  );

  return updated ? getSlideById(slideId) : null;
}

export async function updateSlideImageCrop(
  slideId: string,
  input: {
    cropX: number;
    cropY: number;
    cropZoom: number;
    local4kUrl: string;
  }
) {
  await initStore();

  const cropX = Math.min(1, Math.max(0, Number(input.cropX) || 0));
  const cropY = Math.min(1, Math.max(0, Number(input.cropY) || 0));
  const cropZoom = Math.min(4, Math.max(1, Number(input.cropZoom) || 1));

  await db.$executeRawUnsafe(
    `
      UPDATE slides
      SET crop_x = ?, crop_y = ?, crop_zoom = ?, crop_applied = 1, asset_local4k_url = ?
      WHERE id = ?
    `,
    cropX,
    cropY,
    cropZoom,
    input.local4kUrl,
    slideId
  );

  return getSlideById(slideId);
}

export async function deleteSlide(slideId: string) {
  await initStore();

  const existing = (await db.$queryRawUnsafe<Array<{ id: string; slideshow_id: string; position: number | bigint }>>(
    `SELECT id, slideshow_id, position FROM slides WHERE id = ? LIMIT 1`,
    slideId
  ))[0];

  if (!existing) return null;

  const showId = existing.slideshow_id;

  await db.$executeRawUnsafe(`DELETE FROM slides WHERE id = ?`, slideId);

  await normalizeSlidePositions(showId);

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    showId
  );

  return { showId };
}

/**
 * Bulk remove slides in one SQL statement (plus one reorder).
 * Returns original asset URLs so callers can delete upload folders.
 */
export async function deleteSlidesBulk(
  showId: string,
  slideIds: string[] | "all"
): Promise<{ removed: number; originalUrls: string[] }> {
  await initStore();

  let rows: Array<{ id: string; asset_original_url: string | null }>;
  if (slideIds === "all") {
    rows = await db.$queryRawUnsafe(
      `SELECT id, asset_original_url FROM slides WHERE slideshow_id = ?`,
      showId
    );
    await db.$executeRawUnsafe(`DELETE FROM slides WHERE slideshow_id = ?`, showId);
  } else {
    const uniqueIds = slideIds.filter((id, index) => id && slideIds.indexOf(id) === index);
    if (!uniqueIds.length) return { removed: 0, originalUrls: [] };
    const placeholders = uniqueIds.map(() => "?").join(", ");
    rows = await db.$queryRawUnsafe(
      `SELECT id, asset_original_url FROM slides WHERE slideshow_id = ? AND id IN (${placeholders})`,
      showId,
      ...uniqueIds
    );
    if (!rows.length) return { removed: 0, originalUrls: [] };
    await db.$executeRawUnsafe(
      `DELETE FROM slides WHERE slideshow_id = ? AND id IN (${placeholders})`,
      showId,
      ...uniqueIds
    );
  }

  await normalizeSlidePositions(showId);
  await db.$executeRawUnsafe(
    `UPDATE slideshows SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    showId
  );

  return {
    removed: rows.length,
    originalUrls: rows
      .map((row) => row.asset_original_url)
      .filter((url): url is string => Boolean(url))
  };
}

export async function nextSlidePosition(showId: string) {
  await initStore();
  const row = (await db.$queryRawUnsafe<Array<{ maxPos: number | null }>>(
    `SELECT MAX(position) as maxPos FROM slides WHERE slideshow_id = ?`,
    showId
  ))[0];
  return asNumber(row?.maxPos, -1) + 1;
}

export async function createSlideAtPosition(
  showId: string,
  position: number,
  input: Parameters<typeof createSlide>[1]
) {
  await initStore();

  const id = uid();
  await db.$executeRawUnsafe(
    `
      INSERT INTO slides (
        id, slideshow_id, position, type, original_file_name, custom_subtitle,
        use_file_name_subtitle, text_content, text_layout, text_html, text_css, text_blocks, redirect_url, duration_ms,
        transition_ms, approval_status, uploaded_by, approved_by, approved_at,
        asset_original_filename, asset_original_url,
        asset_local4k_url, asset_webfhd_url, asset_thumb240_url, subtitle_mode, metadata_title, youtube_id, youtube_url, poster_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    id,
    showId,
    position,
    input.type || "IMAGE",
    input.originalFileName || null,
    input.customSubtitle || null,
    input.useFileNameSubtitle === false ? 0 : 1,
    input.textContent || null,
    input.textLayout || "CENTER",
    input.textHtml || null,
    input.textCss || null,
    input.textBlocks ? JSON.stringify(input.textBlocks) : null,
    input.redirectUrl || null,
    input.durationMs || null,
    input.transitionMs || null,
    input.approvalStatus || "APPROVED",
    input.uploadedBy || null,
    input.approvedBy || null,
    input.approvedAt || null,
    input.asset?.originalFilename || null,
    input.asset?.originalUrl || null,
    input.asset?.local4kUrl || null,
    input.asset?.webFhdUrl || null,
    input.asset?.thumb240Url || null,
    input.subtitleMode ?? null,
    input.metadataTitle ?? null,
    input.youtubeId ?? null,
    input.youtubeUrl ?? null,
    input.posterUrl ?? null
  );

  return { id, position };
}

export async function deleteTrack(trackId: string) {
  await initStore();

  const existing = (await db.$queryRawUnsafe<Array<{ id: string; slideshow_id: string; position: number | bigint }>>(
    `SELECT id, slideshow_id, position FROM slideshow_tracks WHERE id = ? LIMIT 1`,
    trackId
  ))[0];

  if (!existing) return null;

  const showId = existing.slideshow_id;

  await db.$executeRawUnsafe(`DELETE FROM slideshow_tracks WHERE id = ?`, trackId);

  const tracks = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM slideshow_tracks WHERE slideshow_id = ? ORDER BY position ASC`,
    showId
  );

  const tempBase = 2_000_000_000;
  for (let i = 0; i < tracks.length; i += 1) {
    await db.$executeRawUnsafe(
      `UPDATE slideshow_tracks SET position = ? WHERE id = ? AND slideshow_id = ?`,
      tempBase + i,
      tracks[i].id,
      showId
    );
  }

  for (let i = 0; i < tracks.length; i += 1) {
    await db.$executeRawUnsafe(
      `UPDATE slideshow_tracks SET position = ? WHERE id = ? AND slideshow_id = ?`,
      i,
      tracks[i].id,
      showId
    );
  }

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    showId
  );

  return { showId };
}

export async function listTextTemplates(userId: string) {
  await initStore();

  const rows = await db.$queryRawUnsafe<Array<TextTemplateRow>>(
    `
      SELECT
        id,
        user_id as userId,
        name,
        html,
        css,
        created_at as createdAt
      FROM text_templates
      WHERE user_id = ?
      ORDER BY created_at DESC
    `,
    userId
  );

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    name: row.name,
    html: row.html,
    css: row.css,
    createdAt: row.createdAt
  }));
}

export async function createTextTemplate(input: {
  userId: string;
  name: string;
  html: string;
  css?: string | null;
}) {
  await initStore();

  const id = uid();

  await db.$executeRawUnsafe(
    `
      INSERT INTO text_templates (id, user_id, name, html, css)
      VALUES (?, ?, ?, ?, ?)
    `,
    id,
    input.userId,
    input.name,
    input.html,
    input.css || null
  );

  return {
    id,
    userId: input.userId,
    name: input.name,
    html: input.html,
    css: input.css || null
  };
}

export async function deleteTextTemplate(templateId: string, userId: string) {
  await initStore();

  await db.$executeRawUnsafe(
    `DELETE FROM text_templates WHERE id = ? AND user_id = ?`,
    templateId,
    userId
  );
}

export async function autosortSlides(showId: string, mode: "NAME" | "DATE") {
  await initStore();

  const slides = await db.$queryRawUnsafe<Array<SlideRow>>(
    `
      SELECT
        id,
        slideshow_id as slideshowId,
        position as "order",
        type,
        original_file_name as originalFileName,
        custom_subtitle as customSubtitle,
        use_file_name_subtitle as useFileNameSubtitle,
        subtitle_mode as subtitleMode,
        metadata_title as metadataTitle,
        youtube_id as "youtubeId",
        youtube_url as "youtubeUrl",
        poster_url as posterUrl,
        text_content as textContent,
        text_layout as textLayout,
        text_html as textHtml,
        text_css as textCss,
        text_blocks as textBlocks,
        redirect_url as redirectUrl,
        duration_ms as durationMs,
        transition_ms as transitionMs,
        asset_original_filename as assetOriginalFilename,
        asset_original_url as assetOriginalUrl,
        asset_local4k_url as assetLocal4kUrl,
        asset_webfhd_url as assetWebFhdUrl,
        asset_thumb240_url as assetThumb240Url,
        created_at as createdAt
      FROM slides
      WHERE slideshow_id = ?
    `,
    showId
  );

  const sorted = [...slides].sort((a, b) => {
    if (mode === "DATE") {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }

    const left = (a.originalFileName || a.assetOriginalFilename || "").toLowerCase();
    const right = (b.originalFileName || b.assetOriginalFilename || "").toLowerCase();
    return left.localeCompare(right, "de");
  });

  await applySlideOrder(
    showId,
    sorted.map((item) => item.id)
  );

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET default_sort_mode = ?, manual_sort_touched = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    mode,
    showId
  );

  return sorted.length;
}

async function applySlideOrder(showId: string, orderedSlideIds: string[]) {
  // Use a high temporary base that cannot collide with leftover 100000+ offsets
  // from previously interrupted reorders.
  const tempBase = 2_000_000_000;
  for (let i = 0; i < orderedSlideIds.length; i += 1) {
    await db.$executeRawUnsafe(
      `UPDATE slides SET position = ? WHERE id = ? AND slideshow_id = ?`,
      tempBase + i,
      orderedSlideIds[i],
      showId
    );
  }

  for (let i = 0; i < orderedSlideIds.length; i += 1) {
    await db.$executeRawUnsafe(
      `UPDATE slides SET position = ? WHERE id = ? AND slideshow_id = ?`,
      i,
      orderedSlideIds[i],
      showId
    );
  }
}

/** Repair gaps / leftover temp positions (e.g. stuck at 100000+). */
export async function normalizeSlidePositions(showId: string) {
  await initStore();
  const rows = await db.$queryRawUnsafe<Array<{ id: string; position: number | bigint }>>(
    `SELECT id, position FROM slides WHERE slideshow_id = ? ORDER BY position ASC, created_at ASC`,
    showId
  );
  if (!rows.length) return 0;

  // If a previous two-step reorder left most slides at 100000+, keep that
  // intended order and append any leftover low-position orphans at the end.
  const high = rows.filter((row) => Number(row.position) >= 100000);
  const orderedIds =
    high.length > 0
      ? [
          ...high.map((row) => row.id),
          ...rows.filter((row) => Number(row.position) < 100000).map((row) => row.id)
        ]
      : rows.map((row) => row.id);

  await applySlideOrder(showId, orderedIds);
  return orderedIds.length;
}

function mergeSlideOrder(previousOrder: string[], nextPartial: string[]) {
  const next = nextPartial.filter((id, index) => nextPartial.indexOf(id) === index);
  const nextSet = new Set(next);
  const missing = previousOrder.filter((id) => !nextSet.has(id));

  // Keep the client's intended order intact. Re-insert any missing IDs after their
  // previous predecessor so they are NOT blindly appended at the end.
  const result = [...next];
  for (const id of missing) {
    const oldIndex = previousOrder.indexOf(id);
    let insertAt = 0;
    for (let index = oldIndex - 1; index >= 0; index -= 1) {
      const predecessor = previousOrder[index];
      const predecessorIndex = result.indexOf(predecessor);
      if (predecessorIndex >= 0) {
        insertAt = predecessorIndex + 1;
        break;
      }
    }
    result.splice(insertAt, 0, id);
  }
  return result;
}

export async function reorderSlides(showId: string, orderedSlideIds: string[]) {
  await initStore();

  if (!orderedSlideIds.length) return 0;

  const existing = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM slides WHERE slideshow_id = ? ORDER BY position ASC, created_at ASC`,
    showId
  );

  const previousOrder = existing.map((item) => item.id);
  const existingSet = new Set(previousOrder);
  const clientOrder = orderedSlideIds.filter(
    (id, index) => existingSet.has(id) && orderedSlideIds.indexOf(id) === index
  );

  const dedupedOrdered = mergeSlideOrder(previousOrder, clientOrder);
  if (!dedupedOrdered.length) return 0;

  await applySlideOrder(showId, dedupedOrdered);

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET manual_sort_touched = 1, default_sort_mode = 'MANUAL', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    showId
  );

  return dedupedOrdered.length;
}

export async function reorderTracks(showId: string, orderedTrackIds: string[]) {
  await initStore();

  if (!orderedTrackIds.length) return 0;

  const existing = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM slideshow_tracks WHERE slideshow_id = ? ORDER BY position ASC`,
    showId
  );

  const existingSet = new Set(existing.map((item) => item.id));
  const dedupedOrdered = orderedTrackIds.filter(
    (id, index) => existingSet.has(id) && orderedTrackIds.indexOf(id) === index
  );

  for (const row of existing) {
    if (!dedupedOrdered.includes(row.id)) {
      dedupedOrdered.push(row.id);
    }
  }

  if (!dedupedOrdered.length) return 0;

  const tempBase = 2_000_000_000;
  for (let i = 0; i < dedupedOrdered.length; i += 1) {
    await db.$executeRawUnsafe(
      `UPDATE slideshow_tracks SET position = ? WHERE id = ? AND slideshow_id = ?`,
      tempBase + i,
      dedupedOrdered[i],
      showId
    );
  }

  for (let i = 0; i < dedupedOrdered.length; i += 1) {
    await db.$executeRawUnsafe(
      `UPDATE slideshow_tracks SET position = ? WHERE id = ? AND slideshow_id = ?`,
      i,
      dedupedOrdered[i],
      showId
    );
  }

  await db.$executeRawUnsafe(
    `UPDATE slideshows SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    showId
  );

  return dedupedOrdered.length;
}
