import { extractPageMediaInTab, rankAndDedupeImages } from "../shared/page-extractor.js";
import { hasApiHostPermission } from "../shared/permissions.js";
import {
  createBoard,
  createPin,
  ensureValidAccessToken,
  listBoards,
  PinterestApiError,
} from "../shared/pinterest-api.js";
import {
  consumePendingDraft,
  getAuthTokens,
  getCachedBoards,
  getSettings,
  recordRecentBoard,
  saveAuthTokens,
  saveCachedBoards,
} from "../shared/storage.js";
import type {
  ExtractedPageMedia,
  ImageCandidate,
  OpinSettings,
  PinterestAuthTokens,
  PinterestBoard,
} from "../shared/types.js";
import {
  buildPinPermalink,
  buildPinterestWebSaveUrl,
  isValidHttpUrl,
  sanitizeUrl,
} from "../shared/url-sanitizer.js";

interface PopupState {
  settings: OpinSettings;
  tokens: PinterestAuthTokens | null;
  hasApiPermission: boolean;
  images: ImageCandidate[];
  selectedImageUrl: string;
  boards: PinterestBoard[];
  selectedBoardId: string;
  boardFilter: string;
  isContextWindow: boolean;
}

function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el as T;
}

const els = {
  modeBadge: getElement<HTMLSpanElement>("mode-badge"),
  openSettingsBtn: getElement<HTMLButtonElement>("open-settings-btn"),
  hintOpenSettingsBtn: getElement<HTMLButtonElement>("hint-open-settings-btn"),
  statusBanner: getElement<HTMLDivElement>("status-banner"),
  toggleCustomImageBtn: getElement<HTMLButtonElement>("toggle-custom-image-btn"),
  customImageRow: getElement<HTMLDivElement>("custom-image-row"),
  customImageInput: getElement<HTMLInputElement>("custom-image-input"),
  applyCustomImageBtn: getElement<HTMLButtonElement>("apply-custom-image-btn"),
  imageGrid: getElement<HTMLDivElement>("image-grid"),
  pinTitle: getElement<HTMLInputElement>("pin-title"),
  pinDescription: getElement<HTMLTextAreaElement>("pin-description"),
  pinLink: getElement<HTMLInputElement>("pin-link"),
  sanitizerNote: getElement<HTMLSpanElement>("sanitizer-note"),
  boardSection: getElement<HTMLElement>("board-section"),
  refreshBoardsBtn: getElement<HTMLButtonElement>("refresh-boards-btn"),
  toggleNewBoardBtn: getElement<HTMLButtonElement>("toggle-new-board-btn"),
  newBoardForm: getElement<HTMLDivElement>("new-board-form"),
  newBoardName: getElement<HTMLInputElement>("new-board-name"),
  newBoardSecret: getElement<HTMLInputElement>("new-board-secret"),
  createBoardBtn: getElement<HTMLButtonElement>("create-board-btn"),
  boardSearch: getElement<HTMLInputElement>("board-search"),
  boardSelect: getElement<HTMLSelectElement>("board-select"),
  webModeHint: getElement<HTMLElement>("web-mode-hint"),
  primaryPinBtn: getElement<HTMLButtonElement>("primary-pin-btn"),
  fallbackWebPinBtn: getElement<HTMLButtonElement>("fallback-web-pin-btn"),
};

let state: PopupState;

function isApiModeReady(): boolean {
  return state.settings.mode === "api_v5" && state.tokens !== null && state.hasApiPermission;
}

function showBanner(
  type: "success" | "error",
  message: string,
  linkHref?: string,
  linkText?: string,
): void {
  els.statusBanner.className = `banner banner-${type}`;
  els.statusBanner.textContent = "";
  els.statusBanner.append(document.createTextNode(message));
  if (linkHref && linkText) {
    els.statusBanner.append(document.createTextNode(" "));
    const anchor = document.createElement("a");
    anchor.href = linkHref;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.textContent = linkText;
    els.statusBanner.append(anchor);
  }
}

function clearBanner(): void {
  els.statusBanner.className = "banner hidden";
  els.statusBanner.textContent = "";
}

function formatSourceLabel(source: ImageCandidate["source"]): string {
  switch (source) {
    case "context":
      return "Picked";
    case "custom":
      return "Custom";
    case "og":
      return "OG";
    case "twitter":
      return "Card";
    case "picture":
    case "img":
      return "Page";
  }
}

function renderImageGrid(): void {
  els.imageGrid.textContent = "";

  if (state.images.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent =
      'No large images found on this page. Click "+ Custom URL" to paste an image link, or pin the website directly.';
    els.imageGrid.append(empty);
    return;
  }

  for (const image of state.images) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = `image-tile${image.url === state.selectedImageUrl ? " selected" : ""}`;
    tile.setAttribute("role", "option");
    tile.setAttribute("aria-selected", String(image.url === state.selectedImageUrl));
    tile.title = image.alt || image.url;

    const imgEl = document.createElement("img");
    imgEl.src = image.url;
    imgEl.alt = image.alt || "Pin candidate";
    imgEl.loading = "lazy";
    imgEl.referrerPolicy = "no-referrer";
    tile.append(imgEl);

    const meta = document.createElement("div");
    meta.className = "image-meta";

    const sourcePill = document.createElement("span");
    sourcePill.className = "image-pill";
    sourcePill.textContent = formatSourceLabel(image.source);
    meta.append(sourcePill);

    if (image.width > 0 && image.height > 0) {
      const dimPill = document.createElement("span");
      dimPill.className = "image-pill";
      dimPill.textContent = `${image.width}×${image.height}`;
      meta.append(dimPill);
    }

    tile.append(meta);
    tile.addEventListener("click", () => {
      state.selectedImageUrl = image.url;
      if (image.alt && !els.pinDescription.value.trim()) {
        els.pinDescription.value = image.alt;
      }
      renderImageGrid();
      updateActionButtons();
    });

    els.imageGrid.append(tile);
  }
}

function getSortedBoards(): PinterestBoard[] {
  const recentOrder = new Map<string, number>();
  state.settings.recentBoardIds.forEach((id, index) => {
    recentOrder.set(id, index);
  });

  const filter = state.boardFilter.trim().toLowerCase();
  const matching = filter
    ? state.boards.filter((board) => board.name.toLowerCase().includes(filter))
    : [...state.boards];

  return matching.sort((a, b) => {
    const recentA = recentOrder.get(a.id);
    const recentB = recentOrder.get(b.id);
    if (recentA !== undefined && recentB !== undefined) return recentA - recentB;
    if (recentA !== undefined) return -1;
    if (recentB !== undefined) return 1;
    return a.name.localeCompare(b.name);
  });
}

function renderBoardSelect(): void {
  const sorted = getSortedBoards();
  els.boardSelect.textContent = "";

  if (sorted.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent =
      state.boards.length === 0 ? "No boards found — create one above" : "No matching boards";
    els.boardSelect.append(option);
    state.selectedBoardId = "";
    updateActionButtons();
    return;
  }

  const recentSet = new Set(state.settings.recentBoardIds);
  const stillAvailable = sorted.some((b) => b.id === state.selectedBoardId);
  if (!stillAvailable) {
    const preferred = sorted.find((b) => b.id === state.settings.defaultBoardId) ?? sorted[0];
    state.selectedBoardId = preferred?.id ?? "";
  }

  for (const board of sorted) {
    const option = document.createElement("option");
    option.value = board.id;
    const prefix = recentSet.has(board.id) ? "★ " : "";
    const privacyTag = board.privacy === "SECRET" ? " [Secret]" : "";
    const countTag = board.pinCount !== undefined ? ` (${board.pinCount})` : "";
    option.textContent = `${prefix}${board.name}${privacyTag}${countTag}`;
    option.selected = board.id === state.selectedBoardId;
    els.boardSelect.append(option);
  }

  updateActionButtons();
}

function updateModeChrome(): void {
  const apiReady = isApiModeReady();
  if (apiReady) {
    const envLabel = state.settings.environment === "sandbox" ? "API v5 · Sandbox" : "API v5";
    els.modeBadge.textContent = envLabel;
    els.modeBadge.className = "badge badge-api";
    els.boardSection.classList.remove("hidden");
    els.webModeHint.classList.add("hidden");
    els.fallbackWebPinBtn.classList.remove("hidden");
    els.primaryPinBtn.textContent = "Save Pin to Board";
  } else {
    els.modeBadge.textContent = "Save Window";
    els.modeBadge.className = "badge";
    els.boardSection.classList.add("hidden");
    els.webModeHint.classList.remove("hidden");
    els.fallbackWebPinBtn.classList.add("hidden");
    els.primaryPinBtn.textContent = "Choose Board on Pinterest →";
  }
  updateActionButtons();
}

function updateActionButtons(): void {
  const linkValid = isValidHttpUrl(els.pinLink.value.trim());
  const hasImage = Boolean(state.selectedImageUrl.trim());

  if (isApiModeReady()) {
    els.primaryPinBtn.disabled = !hasImage || !state.selectedBoardId;
  } else {
    els.primaryPinBtn.disabled = !linkValid && !hasImage;
  }
}

function countRemovedTrackingParams(rawUrl: string, cleanUrl: string): number {
  try {
    const before = Array.from(new URL(rawUrl).searchParams.keys()).length;
    const after = Array.from(new URL(cleanUrl).searchParams.keys()).length;
    return Math.max(0, before - after);
  } catch {
    return 0;
  }
}

function populateFromExtracted(extracted: ExtractedPageMedia, preferredImageUrl?: string): void {
  state.images = rankAndDedupeImages(extracted.images, preferredImageUrl);
  state.selectedImageUrl = preferredImageUrl ?? state.images[0]?.url ?? "";

  const rawLink = extracted.canonicalUrl || extracted.pageUrl;
  const cleanLink = sanitizeUrl(rawLink, state.settings.stripTrackingParams);
  els.pinLink.value = cleanLink;

  const strippedCount = countRemovedTrackingParams(rawLink, cleanLink);
  if (strippedCount > 0) {
    els.sanitizerNote.textContent = `Stripped ${strippedCount} tracker${strippedCount === 1 ? "" : "s"}`;
    els.sanitizerNote.classList.remove("hidden");
  } else {
    els.sanitizerNote.classList.add("hidden");
  }

  els.pinTitle.value = extracted.title.slice(0, 100);
  const selectedImage = state.images.find((img) => img.url === state.selectedImageUrl);
  els.pinDescription.value = (selectedImage?.alt || extracted.description || "").slice(0, 800);

  renderImageGrid();
  updateActionButtons();
}

async function extractFromActiveTab(): Promise<ExtractedPageMedia> {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const fallbackUrl = activeTab?.url ?? "";
  const fallbackTitle = activeTab?.title ?? "";

  if (activeTab?.id !== undefined && isValidHttpUrl(fallbackUrl)) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        func: extractPageMediaInTab,
      });
      const extracted = results[0]?.result as ExtractedPageMedia | undefined;
      if (extracted) {
        return extracted;
      }
    } catch {
      // Restricted tab (brave://, chrome://, webstore, etc.)
    }
  }

  return {
    pageUrl: fallbackUrl,
    canonicalUrl: fallbackUrl,
    title: fallbackTitle,
    description: "",
    images: [],
  };
}

async function getValidToken(): Promise<string> {
  if (!state.tokens) {
    throw new Error("Pinterest API is not connected. Open Settings to connect.");
  }
  return ensureValidAccessToken({
    tokens: state.tokens,
    environment: state.settings.environment,
    appId: state.settings.appId,
    appSecret: state.settings.appSecret,
    onTokensRefreshed: async (refreshed) => {
      state.tokens = refreshed;
      await saveAuthTokens(refreshed);
    },
  });
}

async function loadBoards(forceRefresh: boolean): Promise<void> {
  if (!isApiModeReady()) return;

  if (!forceRefresh) {
    const cached = await getCachedBoards();
    if (cached && cached.environment === state.settings.environment && cached.boards.length > 0) {
      state.boards = cached.boards;
      renderBoardSelect();
      return;
    }
  }

  els.refreshBoardsBtn.disabled = true;
  els.boardSelect.disabled = true;
  try {
    const accessToken = await getValidToken();
    const boards = await listBoards({
      environment: state.settings.environment,
      accessToken,
      includeSecretBoards: state.settings.includeSecretBoards,
    });
    state.boards = boards;
    await saveCachedBoards({
      boards,
      fetchedAt: Date.now(),
      environment: state.settings.environment,
    });
    renderBoardSelect();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load Pinterest boards.";
    showBanner("error", message);
    renderBoardSelect();
  } finally {
    els.refreshBoardsBtn.disabled = false;
    els.boardSelect.disabled = false;
  }
}

async function openPinterestSaveWindow(): Promise<void> {
  const link = sanitizeUrl(els.pinLink.value, state.settings.stripTrackingParams);
  const media = state.selectedImageUrl.trim();
  const descriptionParts = [els.pinTitle.value.trim(), els.pinDescription.value.trim()].filter(
    Boolean,
  );
  const description = descriptionParts.join(" — ");

  const targetUrl = isValidHttpUrl(link) ? link : media;
  if (!isValidHttpUrl(targetUrl)) {
    showBanner("error", "Enter a valid website link or image URL before pinning.");
    return;
  }

  const saveUrl = buildPinterestWebSaveUrl({
    url: targetUrl,
    ...(isValidHttpUrl(media) ? { media } : {}),
    ...(description ? { description } : {}),
  });

  await chrome.windows.create({
    url: saveUrl,
    type: "popup",
    width: 760,
    height: 680,
    focused: true,
  });

  window.close();
}

async function handleApiPinSubmit(): Promise<void> {
  clearBanner();

  const boardId = state.selectedBoardId;
  const imageUrl = state.selectedImageUrl.trim();
  if (!boardId) {
    showBanner("error", "Select a Pinterest board first.");
    return;
  }
  if (!imageUrl) {
    showBanner("error", "Select an image or paste a custom image URL.");
    return;
  }

  els.primaryPinBtn.disabled = true;
  els.primaryPinBtn.textContent = "Saving pin…";

  try {
    const accessToken = await getValidToken();
    const link = sanitizeUrl(els.pinLink.value, state.settings.stripTrackingParams);
    const title = els.pinTitle.value.trim();
    const description = els.pinDescription.value.trim();

    const created = await createPin({
      environment: state.settings.environment,
      accessToken,
      pin: {
        boardId,
        imageUrl,
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
        ...(isValidHttpUrl(link) ? { link } : {}),
      },
    });

    state.settings = await recordRecentBoard(boardId);
    renderBoardSelect();

    const boardName = state.boards.find((b) => b.id === boardId)?.name ?? "your board";
    showBanner("success", `Pinned to "${boardName}"!`, buildPinPermalink(created.id), "View Pin ↗");
  } catch (error) {
    if (error instanceof PinterestApiError) {
      showBanner("error", `Pinterest API error: ${error.message}`);
    } else if (error instanceof Error) {
      showBanner("error", error.message);
    } else {
      showBanner("error", "Could not create pin.");
    }
  } finally {
    els.primaryPinBtn.textContent = "Save Pin to Board";
    updateActionButtons();
  }
}

async function handleCreateBoard(): Promise<void> {
  const name = els.newBoardName.value.trim();
  if (!name) {
    showBanner("error", "Enter a name for the new board.");
    return;
  }

  clearBanner();
  els.createBoardBtn.disabled = true;
  try {
    const accessToken = await getValidToken();
    const created = await createBoard({
      environment: state.settings.environment,
      accessToken,
      name,
      privacy: els.newBoardSecret.checked ? "SECRET" : "PUBLIC",
    });

    state.boards = [created, ...state.boards];
    state.selectedBoardId = created.id;
    state.settings = await recordRecentBoard(created.id);
    await saveCachedBoards({
      boards: state.boards,
      fetchedAt: Date.now(),
      environment: state.settings.environment,
    });

    els.newBoardName.value = "";
    els.newBoardSecret.checked = false;
    els.newBoardForm.classList.add("hidden");
    renderBoardSelect();
    showBanner("success", `Created board "${created.name}".`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create board.";
    showBanner("error", message);
  } finally {
    els.createBoardBtn.disabled = false;
  }
}

function bindEvents(): void {
  const openOptions = () => {
    void chrome.runtime.openOptionsPage();
  };

  els.openSettingsBtn.addEventListener("click", openOptions);
  els.hintOpenSettingsBtn.addEventListener("click", openOptions);

  els.toggleCustomImageBtn.addEventListener("click", () => {
    els.customImageRow.classList.toggle("hidden");
    if (!els.customImageRow.classList.contains("hidden")) {
      els.customImageInput.focus();
    }
  });

  els.applyCustomImageBtn.addEventListener("click", () => {
    const url = els.customImageInput.value.trim();
    if (!isValidHttpUrl(url)) {
      showBanner("error", "Enter a valid http:// or https:// image URL.");
      return;
    }
    clearBanner();
    state.images = rankAndDedupeImages(
      [
        { url, alt: els.pinTitle.value.trim(), width: 0, height: 0, source: "custom" },
        ...state.images,
      ],
      url,
    );
    state.selectedImageUrl = url;
    els.customImageInput.value = "";
    els.customImageRow.classList.add("hidden");
    renderImageGrid();
    updateActionButtons();
  });

  els.pinLink.addEventListener("input", () => {
    updateActionButtons();
  });

  els.boardSearch.addEventListener("input", () => {
    state.boardFilter = els.boardSearch.value;
    renderBoardSelect();
  });

  els.boardSelect.addEventListener("change", () => {
    state.selectedBoardId = els.boardSelect.value;
    updateActionButtons();
  });

  els.refreshBoardsBtn.addEventListener("click", () => {
    clearBanner();
    void loadBoards(true);
  });

  els.toggleNewBoardBtn.addEventListener("click", () => {
    els.newBoardForm.classList.toggle("hidden");
    if (!els.newBoardForm.classList.contains("hidden")) {
      els.newBoardName.focus();
    }
  });

  els.createBoardBtn.addEventListener("click", () => {
    void handleCreateBoard();
  });

  els.primaryPinBtn.addEventListener("click", () => {
    if (isApiModeReady()) {
      void handleApiPinSubmit();
    } else {
      void openPinterestSaveWindow();
    }
  });

  els.fallbackWebPinBtn.addEventListener("click", () => {
    void openPinterestSaveWindow();
  });
}

async function init(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const isContextWindow = params.get("source") === "context";

  const [settings, tokens] = await Promise.all([getSettings(), getAuthTokens()]);
  const hasApiPermission =
    settings.mode === "api_v5" ? await hasApiHostPermission(settings.environment) : false;

  state = {
    settings,
    tokens,
    hasApiPermission,
    images: [],
    selectedImageUrl: "",
    boards: [],
    selectedBoardId: settings.defaultBoardId,
    boardFilter: "",
    isContextWindow,
  };

  bindEvents();
  updateModeChrome();

  if (settings.mode === "api_v5" && (!tokens || !hasApiPermission)) {
    showBanner(
      "error",
      "Direct API v5 mode is selected, but Pinterest is not connected yet. Falling back to Save Window until you connect in Settings.",
    );
  }

  let extracted: ExtractedPageMedia;
  let preferredImageUrl: string | undefined;

  if (isContextWindow) {
    const draft = await consumePendingDraft();
    if (draft) {
      extracted = draft.extracted;
      preferredImageUrl = draft.selectedImageUrl;
    } else {
      extracted = await extractFromActiveTab();
    }
  } else {
    extracted = await extractFromActiveTab();
  }

  populateFromExtracted(extracted, preferredImageUrl);

  if (isApiModeReady()) {
    await loadBoards(false);
  }
}

void init();
