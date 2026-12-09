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

  const toAbsoluteHttpUrl = (raw: string | null | undefined): string => {
    if (!raw) return "";
    const trimmed = raw.trim();
    if (
      !trimmed ||
      trimmed.startsWith("data:") ||
      trimmed.startsWith("javascript:") ||
      trimmed.startsWith("blob:")
    ) {
      return "";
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

    // Split srcset entries without breaking URLs containing unspaced commas.
    const entries = srcset.split(/,\s+(?=[^\s])/);
    for (const entry of entries) {
      const parts = entry.trim().split(/\s+/);
      const rawCandidate = parts[0];
      if (!rawCandidate) continue;
      const resolved = toAbsoluteHttpUrl(rawCandidate);
      if (!resolved) continue;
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
        bestUrl = resolved;
      }
    }

    return bestUrl;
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
  const canonicalUrl = toAbsoluteHttpUrl(canonicalEl?.href) || window.location.href;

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
      const url = toAbsoluteHttpUrl(meta.content);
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

  // 2. JSON-LD structured product/article images (often clean CDN URLs on e-commerce sites)
  const collectJsonLdImages = (node: unknown, depth: number): void => {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        collectJsonLdImages(item, depth + 1);
      }
      return;
    }
    if (typeof node !== "object") return;
    const record = node as {
      image?: unknown;
      "@graph"?: unknown;
    };
    const imgField = record.image;
    const addImageValue = (val: unknown): void => {
      if (typeof val === "string") {
        const url = toAbsoluteHttpUrl(val);
        if (url) {
          registerCandidate({ url, alt: title, width: 0, height: 0, source: "og" });
        }
      } else if (Array.isArray(val)) {
        for (const entry of val) addImageValue(entry);
      } else if (val && typeof val === "object") {
        const obj = val as {
          url?: unknown;
          contentUrl?: unknown;
          width?: unknown;
          height?: unknown;
        };
        const raw =
          (typeof obj.url === "string" && obj.url) ||
          (typeof obj.contentUrl === "string" && obj.contentUrl) ||
          "";
        const url = toAbsoluteHttpUrl(raw);
        if (url) {
          const w = typeof obj.width === "number" ? obj.width : 0;
          const h = typeof obj.height === "number" ? obj.height : 0;
          registerCandidate({ url, alt: title, width: w, height: h, source: "og" });
        }
      }
    };
    if (imgField !== undefined) {
      addImageValue(imgField);
    }
    if (record["@graph"] !== undefined) {
      collectJsonLdImages(record["@graph"], depth + 1);
    }
  };

  const jsonLdScripts = document.querySelectorAll<HTMLScriptElement>(
    'script[type="application/ld+json"]',
  );
  for (const script of jsonLdScripts) {
    const text = script.textContent?.trim();
    if (!text) continue;
    try {
      collectJsonLdImages(JSON.parse(text), 0);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  // 3. <picture> and <img> elements on the page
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
      let webpFallback = "";
      for (const sourceEl of pictureSources) {
        const typeAttr = (sourceEl.type || "").toLowerCase();
        // Prefer JPEG/PNG over WebP/AVIF for maximum Pinterest ingestion compatibility
        if (typeAttr === "image/jpeg" || typeAttr === "image/png" || !typeAttr) {
          const picked = pickBestFromSrcset(sourceEl.srcset);
          if (picked) {
            bestUrl = picked;
            source = "picture";
            break;
          }
        } else if (typeAttr === "image/webp" && !webpFallback) {
          webpFallback = pickBestFromSrcset(sourceEl.srcset);
        }
      }

      if (!bestUrl) {
        bestUrl =
          toAbsoluteHttpUrl(img.getAttribute("data-zoom-image")) ||
          toAbsoluteHttpUrl(img.getAttribute("data-large")) ||
          toAbsoluteHttpUrl(img.getAttribute("data-src")) ||
          toAbsoluteHttpUrl(img.getAttribute("src")) ||
          webpFallback;
        if (bestUrl === webpFallback && webpFallback) {
          source = "picture";
        }
      }
    }

    if (!bestUrl) {
      bestUrl =
        toAbsoluteHttpUrl(img.getAttribute("data-zoom-image")) ||
        toAbsoluteHttpUrl(img.getAttribute("data-large")) ||
        toAbsoluteHttpUrl(img.getAttribute("data-full")) ||
        pickBestFromSrcset(img.getAttribute("data-srcset")) ||
        pickBestFromSrcset(img.srcset) ||
        toAbsoluteHttpUrl(img.getAttribute("data-src")) ||
        toAbsoluteHttpUrl(img.getAttribute("data-lazy-src")) ||
        toAbsoluteHttpUrl(img.getAttribute("data-original")) ||
        toAbsoluteHttpUrl(img.currentSrc) ||
        toAbsoluteHttpUrl(img.getAttribute("src"));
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
