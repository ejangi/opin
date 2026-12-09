import { extractPageMediaInTab } from "../shared/page-extractor.js";
import { setPendingDraft } from "../shared/storage.js";
import type { ExtractedPageMedia, PendingPinDraft } from "../shared/types.js";
import { isValidHttpUrl } from "../shared/url-sanitizer.js";

const MENU_PIN_IMAGE = "opin-pin-image";
const MENU_PIN_PAGE = "opin-pin-page";

function registerContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_PIN_IMAGE,
      title: "Pin image with Opin",
      contexts: ["image"],
    });

    chrome.contextMenus.create({
      id: MENU_PIN_PAGE,
      title: "Pin page with Opin",
      contexts: ["page", "link"],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus();
});

async function extractTabMediaSafely(
  tabId: number | undefined,
  fallbackUrl: string,
  fallbackTitle: string,
): Promise<ExtractedPageMedia> {
  if (tabId !== undefined && isValidHttpUrl(fallbackUrl)) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractPageMediaInTab,
      });
      const extracted = results[0]?.result as ExtractedPageMedia | undefined;
      if (extracted) {
        return extracted;
      }
    } catch {
      // Restricted pages (browser internal pages, extension store, PDFs) fall back cleanly.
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

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_PIN_IMAGE && info.menuItemId !== MENU_PIN_PAGE) {
    return;
  }

  void (async () => {
    const pageUrl =
      info.linkUrl && info.menuItemId === MENU_PIN_PAGE
        ? info.linkUrl
        : info.pageUrl || tab?.url || "";
    const pageTitle = tab?.title ?? "";

    const extracted = await extractTabMediaSafely(tab?.id, pageUrl, pageTitle);

    let selectedImageUrl: string | undefined;
    if (info.menuItemId === MENU_PIN_IMAGE && info.srcUrl) {
      selectedImageUrl = info.srcUrl;
      const existingMatch = extracted.images.find((img) => img.url === info.srcUrl);
      extracted.images = [
        {
          url: info.srcUrl,
          alt: existingMatch?.alt || extracted.title,
          width: existingMatch?.width ?? 0,
          height: existingMatch?.height ?? 0,
          source: "context",
        },
        ...extracted.images.filter((img) => img.url !== info.srcUrl),
      ];
    }

    const draft: PendingPinDraft = {
      extracted,
      createdAt: Date.now(),
      ...(selectedImageUrl ? { selectedImageUrl } : {}),
      ...(tab?.windowId !== undefined ? { sourceWindowId: tab.windowId } : {}),
    };

    await setPendingDraft(draft);

    await chrome.windows.create({
      url: chrome.runtime.getURL("popup.html?source=context"),
      type: "popup",
      width: 460,
      height: 700,
      focused: true,
    });
  })();
});
