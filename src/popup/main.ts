import { extractPageMediaInTab, rankAndDedupeImages } from "../shared/page-extractor.js";
import { consumePendingDraft, getSettings } from "../shared/storage.js";
import type { ExtractedPageMedia, ImageCandidate, OpinSettings } from "../shared/types.js";
import { buildPinterestWebSaveUrl, isValidHttpUrl, sanitizeUrl } from "../shared/url-sanitizer.js";

interface PopupState {
  settings: OpinSettings;
  images: ImageCandidate[];
  selectedImageUrl: string;
  isContextWindow: boolean;
  sourceWindowId?: number;
}

function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el as T;
}

const els = {
  openSettingsBtn: getElement<HTMLButtonElement>("open-settings-btn"),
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
  primaryPinBtn: getElement<HTMLButtonElement>("primary-pin-btn"),
};

let state: PopupState;

function showBanner(type: "success" | "error", message: string): void {
  els.statusBanner.className = `banner banner-${type}`;
  els.statusBanner.textContent = message;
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
      updateActionButton();
    });

    els.imageGrid.append(tile);
  }
}

function updateActionButton(): void {
  const linkValid = isValidHttpUrl(els.pinLink.value.trim());
  const hasImage = Boolean(state.selectedImageUrl.trim());
  els.primaryPinBtn.disabled = !linkValid && !hasImage;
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
  updateActionButton();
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

async function resolveTargetNormalWindowId(): Promise<number | undefined> {
  if (!state.isContextWindow) {
    return undefined;
  }

  if (state.sourceWindowId !== undefined) {
    try {
      const win = await chrome.windows.get(state.sourceWindowId);
      if (win.type === "normal" && win.id !== undefined) {
        return win.id;
      }
    } catch {
      // Fall through to last focused normal window
    }
  }

  try {
    const lastNormal = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
    return lastNormal.id;
  } catch {
    return undefined;
  }
}

async function openPinterestSaveTab(): Promise<void> {
  clearBanner();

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

  if (media && !isValidHttpUrl(media)) {
    showBanner(
      "error",
      "The selected image is not a public http(s) URL. Pick another image or paste a direct image URL.",
    );
    return;
  }

  const saveUrl = buildPinterestWebSaveUrl({
    url: targetUrl,
    ...(media ? { media } : {}),
    ...(description ? { description } : {}),
  });

  const targetWindowId = await resolveTargetNormalWindowId();
  await chrome.tabs.create({
    url: saveUrl,
    active: true,
    ...(targetWindowId !== undefined ? { windowId: targetWindowId } : {}),
  });

  if (targetWindowId !== undefined) {
    await chrome.windows.update(targetWindowId, { focused: true }).catch(() => undefined);
  }

  window.close();
}

function bindEvents(): void {
  els.openSettingsBtn.addEventListener("click", () => {
    void chrome.runtime.openOptionsPage();
  });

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
    updateActionButton();
  });

  els.pinLink.addEventListener("input", () => {
    updateActionButton();
  });

  els.primaryPinBtn.addEventListener("click", () => {
    void openPinterestSaveTab();
  });
}

async function init(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const isContextWindow = params.get("source") === "context";
  const settings = await getSettings();

  state = {
    settings,
    images: [],
    selectedImageUrl: "",
    isContextWindow,
  };

  bindEvents();

  let extracted: ExtractedPageMedia;
  let preferredImageUrl: string | undefined;

  if (isContextWindow) {
    const draft = await consumePendingDraft();
    if (draft) {
      extracted = draft.extracted;
      preferredImageUrl = draft.selectedImageUrl;
      if (draft.sourceWindowId !== undefined) {
        state.sourceWindowId = draft.sourceWindowId;
      }
    } else {
      extracted = await extractFromActiveTab();
    }
  } else {
    extracted = await extractFromActiveTab();
  }

  populateFromExtracted(extracted, preferredImageUrl);
}

void init();
