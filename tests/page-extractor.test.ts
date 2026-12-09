import { describe, expect, it } from "vitest";
import { rankAndDedupeImages } from "../src/shared/page-extractor.js";
import type { ImageCandidate } from "../src/shared/types.js";

describe("rankAndDedupeImages", () => {
  it("ranks context and OG images ahead of regular images and sorts regular images by area", () => {
    const candidates: ImageCandidate[] = [
      {
        url: "https://example.com/small.jpg",
        alt: "Small",
        width: 200,
        height: 200,
        source: "img",
      },
      {
        url: "https://example.com/large.jpg",
        alt: "Large",
        width: 1200,
        height: 800,
        source: "img",
      },
      { url: "https://example.com/og.jpg", alt: "Hero", width: 0, height: 0, source: "og" },
      {
        url: "https://example.com/picked.jpg",
        alt: "Right clicked",
        width: 300,
        height: 300,
        source: "context",
      },
    ];

    const ranked = rankAndDedupeImages(candidates);
    expect(ranked.map((img) => img.url)).toEqual([
      "https://example.com/picked.jpg",
      "https://example.com/og.jpg",
      "https://example.com/large.jpg",
      "https://example.com/small.jpg",
    ]);
  });

  it("deduplicates identical URLs while keeping richest source, alt, and dimensions", () => {
    const candidates: ImageCandidate[] = [
      { url: "https://example.com/hero.jpg", alt: "", width: 0, height: 0, source: "og" },
      {
        url: "https://example.com/hero.jpg",
        alt: "Mountain cabin",
        width: 1600,
        height: 900,
        source: "img",
      },
      { url: "   ", alt: "Blank", width: 500, height: 500, source: "img" },
    ];

    const ranked = rankAndDedupeImages(candidates);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toEqual({
      url: "https://example.com/hero.jpg",
      alt: "Mountain cabin",
      width: 1600,
      height: 900,
      source: "og",
    });
  });

  it("pins preferredUrl to the very top when provided", () => {
    const candidates: ImageCandidate[] = [
      { url: "https://example.com/og.jpg", alt: "OG", width: 1200, height: 630, source: "og" },
      { url: "https://example.com/a.jpg", alt: "A", width: 400, height: 400, source: "img" },
    ];

    const ranked = rankAndDedupeImages(candidates, "https://example.com/a.jpg");
    expect(ranked[0]?.url).toBe("https://example.com/a.jpg");
  });
});
