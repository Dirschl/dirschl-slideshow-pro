import { randomUUID } from "crypto";
import { db } from "@/lib/db";

let tableReady: Promise<unknown> | undefined;

function ensureSubtitlePresetTable() {
  tableReady ??= db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS subtitle_presets (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      css TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      UNIQUE (user_id, name_key)
    )
  `).catch((error: unknown) => {
    tableReady = undefined;
    throw error;
  });
  return tableReady;
}

const presetFields = { id: true, name: true, css: true } as const;

export async function listSubtitlePresets(userId: string) {
  await ensureSubtitlePresetTable();
  return db.subtitlePreset.findMany({
    where: { userId },
    orderBy: { nameKey: "asc" },
    select: presetFields
  });
}

export async function createSubtitlePreset(input: {
  userId: string;
  name: string;
  css: string;
  legacyId?: string;
}) {
  await ensureSubtitlePresetTable();
  const { userId, name, css, legacyId } = input;
  const nameKey = name.normalize("NFC").toLowerCase();
  try {
    const preset = await db.subtitlePreset.create({
      data: { id: legacyId ?? randomUUID(), userId, name, nameKey, css },
      select: presetFields
    });
    return { preset, duplicate: false };
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) {
      throw error;
    }
    const existing = await db.subtitlePreset.findFirst({
      where: { userId, OR: [{ nameKey }, ...(legacyId ? [{ id: legacyId }] : [])] },
      select: presetFields
    });
    return { preset: existing, duplicate: !legacyId || existing?.css !== css };
  }
}

export async function deleteSubtitlePreset(userId: string, id: string) {
  await ensureSubtitlePresetTable();
  await db.subtitlePreset.deleteMany({ where: { id, userId } });
}
