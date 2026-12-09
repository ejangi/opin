import { describe, expect, it } from "vitest";
import {
  buildPinterestWebSaveUrl,
  isTrackingParam,
  isValidHttpUrl,
  sanitizeUrl,
} from "../src/shared/url-sanitizer.js";

describe("url-sanitizer", () => {
  it("validates http and https URLs only", () => {
    expect(isValidHttpUrl("https://example.com/path")).toBe(true);
    expect(isValidHttpUrl("http://example.com")).toBe(true);
    expect(isValidHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isValidHttpUrl("brave://extensions")).toBe(false);
    expect(isValidHttpUrl("chrome://settings")).toBe(false);
    expect(isValidHttpUrl("not a url")).toBe(false);
  });

  it("identifies common tracking parameters including Pinterest epik", () => {
    expect(isTrackingParam("utm_source")).toBe(true);
    expect(isTrackingParam("UTM_CAMPAIGN")).toBe(true);
    expect(isTrackingParam("fbclid")).toBe(true);
    expect(isTrackingParam("gclid")).toBe(true);
    expect(isTrackingParam("epik")).toBe(true);
    expect(isTrackingParam("article_id")).toBe(false);
    expect(isTrackingParam("page")).toBe(false);
  });

  it("strips tracking parameters while keeping functional parameters and hash", () => {
    const dirty =
      "https://example.com/recipe?id=42&utm_source=newsletter&fbclid=abc123&epik=dj0yJnU9&sort=asc#steps";
    expect(sanitizeUrl(dirty, true)).toBe("https://example.com/recipe?id=42&sort=asc#steps");
  });

  it("preserves query parameters when stripTracking is false", () => {
    const raw = "https://example.com/post?utm_source=rss&id=7";
    expect(sanitizeUrl(raw, false)).toBe(raw);
  });

  it("builds a properly encoded Pinterest web save URL", () => {
    const saveUrl = buildPinterestWebSaveUrl({
      url: "https://example.com/a?x=1&y=2",
      media: "https://cdn.example.com/photo.jpg",
      description: "Clean desk setup",
    });

    const parsed = new URL(saveUrl);
    expect(parsed.origin).toBe("https://www.pinterest.com");
    expect(parsed.pathname).toBe("/pin/create/button/");
    expect(saveUrl).toContain("description=Clean%20desk%20setup");
    expect(parsed.searchParams.get("url")).toBe("https://example.com/a?x=1&y=2");
    expect(parsed.searchParams.get("media")).toBe("https://cdn.example.com/photo.jpg");
    expect(parsed.searchParams.get("description")).toBe("Clean desk setup");
  });

  it("caps very long web save descriptions cleanly", () => {
    const saveUrl = buildPinterestWebSaveUrl({
      url: "https://example.com",
      description: "a".repeat(700),
    });
    const parsed = new URL(saveUrl);
    expect(parsed.searchParams.get("description")).toHaveLength(500);
  });

  it("omits optional web save params when empty", () => {
    const saveUrl = buildPinterestWebSaveUrl({ url: "https://example.com" });
    const parsed = new URL(saveUrl);
    expect(parsed.searchParams.has("media")).toBe(false);
    expect(parsed.searchParams.has("description")).toBe(false);
  });
});
