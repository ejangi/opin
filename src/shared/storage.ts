import { DEFAULT_SETTINGS, type OpinSettings, type PendingPinDraft } from "./types.js";

const STORAGE_KEYS = {
  SETTINGS: "opin_settings",
  PENDING_DRAFT: "opin_pending_draft",
} as const;

export async function getSettings(): Promise<OpinSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const stored = result[STORAGE_KEYS.SETTINGS] as Partial<OpinSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
  };
}

export async function saveSettings(partial: Partial<OpinSettings>): Promise<OpinSettings> {
  const current = await getSettings();
  const next: OpinSettings = {
    ...current,
    ...partial,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

export async function setPendingDraft(draft: PendingPinDraft): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.PENDING_DRAFT]: draft });
}

export async function consumePendingDraft(): Promise<PendingPinDraft | null> {
  const result = await chrome.storage.session.get(STORAGE_KEYS.PENDING_DRAFT);
  const draft = result[STORAGE_KEYS.PENDING_DRAFT] as PendingPinDraft | undefined;
  if (draft) {
    await chrome.storage.session.remove(STORAGE_KEYS.PENDING_DRAFT);
  }
  return draft ?? null;
}
