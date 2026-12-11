import { subtitleLibraryKey, type SavedSubtitlePreset } from "./subtitle-drafts";

export async function fetchSubtitleLibrary(userId: string) {
  const aliases: Record<string, string> = {};
  const legacyKey = subtitleLibraryKey(userId);

  // The earlier desktop release kept named presets in its webview storage.
  // Import them without replacing a different preset with the same name.
  try {
    const stored = JSON.parse(localStorage.getItem(legacyKey) || "[]") as unknown;
    if (Array.isArray(stored) && stored.length) {
      const remaining: SavedSubtitlePreset[] = [];
      for (const entry of stored) {
        if (!entry || typeof entry.id !== "string" ||
            typeof entry.name !== "string" || typeof entry.css !== "string") continue;
        try {
          const response = await fetch("/api/subtitle-presets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ legacyId: entry.id, name: entry.name, css: entry.css })
          });
          if (!response.ok) {
            remaining.push(entry);
            continue;
          }
          const { preset } = await response.json() as { preset: SavedSubtitlePreset };
          aliases[entry.id] = preset.id;
        } catch {
          remaining.push(entry);
        }
      }
      localStorage.setItem(legacyKey, JSON.stringify(remaining));
    }
  } catch {
    // The database library also works when older webview storage is unavailable.
  }

  const response = await fetch("/api/subtitle-presets", { cache: "no-store" });
  if (!response.ok) throw new Error("Subtitle preset library unavailable");
  const { presets } = await response.json() as { presets: SavedSubtitlePreset[] };
  return { presets, aliases };
}
