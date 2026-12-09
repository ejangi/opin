import type { ExtractedPageMedia, ImageCandidate, ImageSource } from "./types.js";

/**
 * Self-contained DOM extractor executed on-demand in the active tab via
 * `chrome.scripting.executeScript({ target: { tabId }, func: extractPageMediaInTab })`.
 *
 * IMPORTANT: Do not reference any module-level variables or helper functions
 * inside this function body so Chrome's function serialization remains
 * completely self-contained after bundling.
 */
export function extractPageMediaInTab(): ExtractedPageMedia {
  const MIN_DIMENSION = 80;

  const toAbsoluteUrl = (raw: string | null | undefined): string => {
    if (!raw) return "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("javascript:") || trimmed.startsWith("blob:")) {
      return "";
    }
    if (trimmed.startsWith("data:image/svg")) {
      return "";
    }
    if (trimmed.startsWith("data:image/")) {
      return trimmed;
    }
    try {
      const resolved = new URL(trimmed, document.baseURI);
      if (resolved.protocol === "http:" || resolved.protocol === "https:") {
        return resolved.toString();
      }
      return "";
    } catch {
      return "";
    }
  };

  const pickBestFromSrcset = (srcset: string | null | undefined): string => {
    if (!srcset) return "";
    let bestUrl = "";
    let bestScore = -1;

    // Split srcset entries without breaking data URIs or URLs containing commas.
    const entries = srcset.split(/,\s+(?=[^\s])/);
    for (const entry of entries) {
      const parts = entry.trim().split(/\s+/);
      const rawCandidate = parts[0];
      if (!rawCandidate) continue;
      const descriptor = parts[1] ?? "";
      let score = 1;
      if (descriptor.endsWith("w")) {
        const parsed = Number.parseInt(descriptor.slice(0, -1), 10);
        if (Number.isFinite(parsed)) score = parsed;
      } else if (descriptor.endsWith("x")) {
        const parsed = Number.parseFloat(descriptor.slice(0, -1));
        if (Number.isFinite(parsed)) score = parsed * 1000;
      }
      if (score >= bestScore) {
        bestScore = score;
        bestUrl = rawCandidate;
      }
    }

    return toAbsoluteUrl(bestUrl);
  };

  const getMetaContent = (selectors: string[]): string => {
    for (const selector of selectors) {
      const el = document.querySelector<HTMLMetaElement>(selector);
      const content = el?.content?.trim();
      if (content) return content;
    }
    return "";
  };

  const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const canonicalUrl = toAbsoluteUrl(canonicalEl?.href) || window.location.href;

  const title =
    getMetaContent(['meta[property="og:title"]', 'meta[name="twitter:title"]']) ||
    document.title.trim();

  const description = getMetaContent([
    'meta[property="og:description"]',
    'meta[name="twitter:description"]',
    'meta[name="description"]',
  ]);

  const seen = new Map<string, ImageCandidate>();

  const registerCandidate = (candidate: ImageCandidate): void => {
    if (!candidate.url) return;
    const existing = seen.get(candidate.url);
    if (!existing) {
      seen.set(candidate.url, candidate);
      return;
    }
    const existingArea = existing.width * existing.height;
    const candidateArea = candidate.width * candidate.height;
    const shouldUpgradeDimensions = candidateArea > existingArea;
    seen.set(candidate.url, {
      url: existing.url,
      alt: existing.alt || candidate.alt,
      width: shouldUpgradeDimensions ? candidate.width : existing.width,
      height: shouldUpgradeDimensions ? candidate.height : existing.height,
      source:
        existing.source === "og" || existing.source === "twitter"
          ? existing.source
          : candidate.source,
    });
  };

  // 1. Open Graph & Twitter card hero images
  const ogSelectors: Array<{ selector: string; source: ImageSource }> = [
    { selector: 'meta[property="og:image:secure_url"]', source: "og" },
    { selector: 'meta[property="og:image"]', source: "og" },
    { selector: 'meta[name="twitter:image"]', source: "twitter" },
    { selector: 'meta[property="twitter:image"]', source: "twitter" },
  ];

  const ogWidth = Number.parseInt(getMetaContent(['meta[property="og:image:width"]']), 10) || 0;
  const ogHeight = Number.parseInt(getMetaContent(['meta[property="og:image:height"]']), 10) || 0;
  const ogAlt = getMetaContent(['meta[property="og:image:alt"]', 'meta[name="twitter:image:alt"]']);

  for (const { selector, source } of ogSelectors) {
    const metas = document.querySelectorAll<HTMLMetaElement>(selector);
    for (const meta of metas) {
      const url = toAbsoluteUrl(meta.content);
      if (url) {
        registerCandidate({
          url,
          alt: ogAlt || title,
          width: source === "og" ? ogWidth : 0,
          height: source === "og" ? ogHeight : 0,
          source,
        });
      }
    }
  }

  // 2. <picture> and <img> elements on the page
  const images = document.querySelectorAll<HTMLImageElement>("img");
  for (const img of images) {
    const rect = img.getBoundingClientRect();
    const width = img.naturalWidth || Math.round(rect.width) || img.width || 0;
    const height = img.naturalHeight || Math.round(rect.height) || img.height || 0;

    // Skip obvious tracking pixels, favicons, and tiny UI icons when dimensions are known
    if ((width > 0 && width < MIN_DIMENSION) || (height > 0 && height < MIN_DIMENSION)) {
      continue;
    }

    let bestUrl = "";
    let source: ImageSource = "img";

    const parentPicture = img.closest("picture");
    if (parentPicture) {
      const pictureSources = parentPicture.querySelectorAll<HTMLSourceElement>("source[srcset]");
      for (const sourceEl of pictureSources) {
        const typeAttr = (sourceEl.type || "").toLowerCase();
        // Prefer standard web image formats when picking from <picture>
        if (
          typeAttr &&
          typeAttr !== "image/jpeg" &&
          typeAttr !== "image/png" &&
          typeAttr !== "image/webp"
        ) {
          continue;
        }
        const picked = pickBestFromSrcset(sourceEl.srcset);
        if (picked) {
          bestUrl = picked;
          source = "picture";
          break;
        }
      }
    }

    if (!bestUrl) {
      bestUrl =
        pickBestFromSrcset(img.srcset) ||
        toAbsoluteUrl(img.currentSrc) ||
        toAbsoluteUrl(img.getAttribute("src")) ||
        toAbsoluteUrl(img.getAttribute("data-src")) ||
        toAbsoluteUrl(img.getAttribute("data-original"));
    }

    if (!bestUrl) continue;

    registerCandidate({
      url: bestUrl,
      alt: (img.alt || img.title || "").trim(),
      width,
      height,
      source,
    });
  }

  return {
    pageUrl: window.location.href,
    canonicalUrl,
    title,
    description,
    images: Array.from(seen.values()),
  };
}

const SOURCE_PRIORITY: Record<ImageSource, number> = {
  context: 5,
  custom: 4,
  og: 3,
  twitter: 2,
  picture: 1,
  img: 1,
};

export function rankAndDedupeImages(
  images: ImageCandidate[],
  preferredUrl?: string,
): ImageCandidate[] {
  const deduped = new Map<string, ImageCandidate>();

  for (const image of images) {
    const url = image.url.trim();
    if (!url) continue;
    const existing = deduped.get(url);
    if (!existing) {
      deduped.set(url, { ...image, url });
      continue;
    }
    const existingArea = existing.width * existing.height;
    const nextArea = image.width * image.height;
    const keepSource =
      SOURCE_PRIORITY[image.source] > SOURCE_PRIORITY[existing.source]
        ? image.source
        : existing.source;

    deduped.set(url, {
      url,
      alt: existing.alt || image.alt,
      width: nextArea > existingArea ? image.width : existing.width,
      height: nextArea > existingArea ? image.height : existing.height,
      source: keepSource,
    });
  }

  return Array.from(deduped.values()).sort((a, b) => {
    if (preferredUrl) {
      if (a.url === preferredUrl && b.url !== preferredUrl) return -1;
      if (b.url === preferredUrl && a.url !== preferredUrl) return 1;
    }

    const priorityDiff = SOURCE_PRIORITY[b.source] - SOURCE_PRIORITY[a.source];
    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    const areaA = a.width * a.height;
    const areaB = b.width * b.height;
    if (areaB !== areaA) {
      return areaB - areaA;
    }

    return 0;
  });
}
