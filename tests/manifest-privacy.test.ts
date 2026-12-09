import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface ManifestLike {
  manifest_version: number;
  permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  content_scripts?: unknown[];
}

describe("manifest privacy invariants", () => {
  const manifestPath = resolve(import.meta.dirname, "../public/manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ManifestLike;

  it("uses Manifest V3 with zero persistent content_scripts", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.content_scripts).toBeUndefined();
  });

  it("never requests browsing history, broad tab reading, cookies, or network interception", () => {
    const forbidden = [
      "tabs",
      "history",
      "cookies",
      "webRequest",
      "webNavigation",
      "browsingData",
      "<all_urls>",
    ];
    for (const permission of forbidden) {
      expect(manifest.permissions ?? []).not.toContain(permission);
    }
    expect(manifest.host_permissions).toBeUndefined();
  });

  it("restricts optional_host_permissions strictly to Pinterest v5 API origins", () => {
    expect(manifest.optional_host_permissions).toEqual([
      "https://api.pinterest.com/*",
      "https://api-sandbox.pinterest.com/*",
    ]);
  });
});
