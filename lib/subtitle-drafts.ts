import { SUBTITLE_PRESETS } from "./subtitle-style";

export type SavedSubtitlePreset = {
  id: string;
  name: string;
  css: string;
};

export type SubtitleDraft = {
  showId: string;
  savedCss: string;
  selection: string;
  versions: Record<string, string>;
};

const storagePrefix = "slideshow-pro:subtitle";

export function subtitleLibraryKey(userId: string) {
  return `${storagePrefix}:library:${userId}`;
}

export function subtitleDraftKey(userId: string, showId: string) {
  return `${storagePrefix}:draft:${userId}:${showId}`;
}

export function findMatchingBuiltInPreset(preset: Pick<SavedSubtitlePreset, "name" | "css">) {
  return SUBTITLE_PRESETS.find((item) =>
    item.name.toLowerCase() === preset.name.trim().toLowerCase() &&
    item.css.trim() === preset.css.trim());
}

export function getSubtitleDraftCss(draft: SubtitleDraft, library: SavedSubtitlePreset[]) {
  if (Object.hasOwn(draft.versions, draft.selection)) return draft.versions[draft.selection];
  return SUBTITLE_PRESETS.find((preset) => preset.id === draft.selection)?.css
    ?? library.find((preset) => preset.id === draft.selection)?.css
    ?? "";
}

export function startSubtitleDraft(
  showId: string,
  savedCss: string,
  library: SavedSubtitlePreset[],
  recovered?: SubtitleDraft | null
): SubtitleDraft {
  const match = [...SUBTITLE_PRESETS, ...library].find((preset) => preset.css.trim() === savedCss);
  const knownSelections = ["custom", ...SUBTITLE_PRESETS.map(({ id }) => id), ...library.map(({ id }) => id)];
  const previous = recovered?.showId === showId ? recovered : null;
  const versions = { ...previous?.versions };
  const previouslySelectedPreset = library.find(({ id }) => id === previous?.selection);
  const promotedPreset = previouslySelectedPreset && findMatchingBuiltInPreset(previouslySelectedPreset);
  const migratedSelection = previous?.selection === "show" ? "custom" : promotedPreset?.id ?? previous?.selection;

  if (promotedPreset && previouslySelectedPreset && Object.hasOwn(versions, previouslySelectedPreset.id)) {
    versions[promotedPreset.id] = versions[previouslySelectedPreset.id];
  }

  if (previous?.selection === "show" && previous.savedCss === savedCss) {
    versions.custom = versions.show ?? savedCss;
  } else if (!match && savedCss && !Object.hasOwn(versions, "custom")) {
    versions.custom = savedCss;
  }
  delete versions.show;

  const canResume = previous?.savedCss === savedCss &&
    migratedSelection !== undefined && knownSelections.includes(migratedSelection);
  return {
    showId,
    savedCss,
    selection: canResume && migratedSelection ? migratedSelection : match?.id ?? "custom",
    versions
  };
}
