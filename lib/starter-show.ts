import { randomBytes, randomUUID } from "node:crypto";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { db } from "@/lib/db";
import { derivativeFilenames } from "@/lib/media-names";
import { getRuntimeStorageRoot } from "@/lib/runtime-storage";
import { initStore } from "@/lib/slideshow-store";

const starterAssets = [
  { stem: "alpine-lake", de: "Morgen am Bergsee", en: "Morning by the lake" },
  { stem: "alpine-meadow", de: "Über die Almwiese", en: "Across the meadow" },
  { stem: "alpine-sunset", de: "Abendlicht über den Alpen", en: "Evening light in the Alps" }
];

const starterKey = "starter-show-v1";
const trackName = "alpine-light.mp3";

let initialization: Promise<void> | undefined;

export function ensureStarterShow(userId: string, language: string) {
  const bundleDir = process.env.SLIDESHOW_DEMO_DIR;
  if (!bundleDir) return;

  initialization ??= installStarterShow(bundleDir, userId, /^de\b/i.test(language)).catch((error: unknown) => {
    initialization = undefined;
    console.warn("Could not install the optional starter slideshow:", error);
  });
  return initialization;
}

async function installStarterShow(bundleDir: string, userId: string, german: boolean) {
  await initStore();
  await db.$executeRaw`
    CREATE TABLE IF NOT EXISTS desktop_initialization (
      id TEXT PRIMARY KEY NOT NULL
    )
  `;

  const id = "starter-" + randomUUID();
  const uploadDir = join(getRuntimeStorageRoot(), "uploads", id);

  async function installAsset(folder: string, name: string) {
    await mkdir(join(uploadDir, folder), { recursive: true });
    await copyFile(join(bundleDir, name), join(uploadDir, folder, name));
    return `/uploads/${id}/${folder}/${name}`;
  }

  try {
    await db.$transaction(async (tx) => {
      const claimed = await tx.$executeRaw`
        INSERT INTO desktop_initialization (id) VALUES (${starterKey})
        ON CONFLICT (id) DO NOTHING
      `;
      if (!claimed) return;

      // Record the first run for existing libraries as well, even if they are emptied later.
      const existing = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM slideshows LIMIT 1`;
      if (existing.length) return;

      const title = german ? "Beispielshow · Ein Tag in den Alpen" : "Demo slideshow · A day in the Alps";
      const token = randomBytes(24).toString("hex");
      await tx.$executeRaw`
        INSERT INTO slideshows (
          id, slug, title, owner_id, seo_title, access_mode, access_token,
          audio_enabled, muted_by_default, public_enabled, downloads_enabled, blend_mode
        ) VALUES (${id}, 'starter-alpine-day', ${title}, ${userId}, ${title}, 'token', ${token},
          1, 1, 0, 0, 'SOFT')
      `;

      for (const [position, image] of starterAssets.entries()) {
        const name = image.stem + ".jpg";
        const thumbName = derivativeFilenames(image.stem, ".jpg").thumb240;
        const originalUrl = await installAsset(image.stem, name);
        const thumbUrl = await installAsset(image.stem, thumbName);
        await tx.$executeRaw`
          INSERT INTO slides (
            id, slideshow_id, position, type, original_file_name, custom_subtitle,
            use_file_name_subtitle, asset_original_filename, asset_original_url, asset_thumb240_url
          ) VALUES (${randomUUID()}, ${id}, ${position}, 'IMAGE', ${name},
            ${german ? image.de : image.en}, 0, ${name}, ${originalUrl}, ${thumbUrl})
        `;
      }

      const trackUrl = await installAsset("music", trackName);
      await tx.$executeRaw`
        INSERT INTO slideshow_tracks (
          id, slideshow_id, position, title, artist, original_filename, original_url, local4k_url, webfhd_url
        ) VALUES (${randomUUID()}, ${id}, 0, 'Alpine Light', 'Slideshow Pro Demo',
          ${trackName}, ${trackUrl}, ${trackUrl}, ${trackUrl})
      `;
    }, { timeout: 15_000 });
  } catch (error) {
    await rm(uploadDir, { recursive: true, force: true });
    throw error;
  }
}
