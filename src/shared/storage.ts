import {
  type CachedBoards,
  DEFAULT_SETTINGS,
  type OpinSettings,
  type PendingPinDraft,
  type PinterestAuthTokens,
} from "./types.js";

const STORAGE_KEYS = {
  SETTINGS: "opin_settings",
  AUTH_TOKENS: "opin_auth_tokens",
  CACHED_BOARDS: "opin_cached_boards",
  PENDING_DRAFT: "opin_pending_draft",
} as const;

const MAX_RECENT_BOARDS = 5;

export async function getSettings(): Promise<OpinSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const stored = result[STORAGE_KEYS.SETTINGS] as Partial<OpinSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    recentBoardIds: Array.isArray(stored?.recentBoardIds) ? stored.recentBoardIds : [],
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

export async function recordRecentBoard(boardId: string): Promise<OpinSettings> {
  const current = await getSettings();
  const filtered = current.recentBoardIds.filter((id) => id !== boardId);
  const recentBoardIds = [boardId, ...filtered].slice(0, MAX_RECENT_BOARDS);
  return saveSettings({
    recentBoardIds,
    defaultBoardId: boardId,
  });
}

export async function getAuthTokens(): Promise<PinterestAuthTokens | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.AUTH_TOKENS);
  const tokens = result[STORAGE_KEYS.AUTH_TOKENS] as PinterestAuthTokens | undefined;
  if (!tokens?.accessToken) {
    return null;
  }
  return tokens;
}

export async function saveAuthTokens(tokens: PinterestAuthTokens): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.AUTH_TOKENS]: tokens });
}

export async function clearAuthTokens(): Promise<void> {
  await chrome.storage.local.remove([STORAGE_KEYS.AUTH_TOKENS, STORAGE_KEYS.CACHED_BOARDS]);
}

export async function getCachedBoards(): Promise<CachedBoards | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.CACHED_BOARDS);
  const cached = result[STORAGE_KEYS.CACHED_BOARDS] as CachedBoards | undefined;
  if (!cached || !Array.isArray(cached.boards)) {
    return null;
  }
  return cached;
}

export async function saveCachedBoards(cached: CachedBoards): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.CACHED_BOARDS]: cached });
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
