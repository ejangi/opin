import type { PinterestEnvironment } from "./types.js";

export function getApiHostOrigin(environment: PinterestEnvironment): string {
  return environment === "sandbox"
    ? "https://api-sandbox.pinterest.com/*"
    : "https://api.pinterest.com/*";
}

export async function hasApiHostPermission(environment: PinterestEnvironment): Promise<boolean> {
  return chrome.permissions.contains({
    origins: [getApiHostOrigin(environment)],
  });
}

export async function requestApiHostPermission(
  environment: PinterestEnvironment,
): Promise<boolean> {
  return chrome.permissions.request({
    origins: [getApiHostOrigin(environment)],
  });
}

export async function revokeAllApiHostPermissions(): Promise<boolean> {
  return chrome.permissions.remove({
    origins: ["https://api.pinterest.com/*", "https://api-sandbox.pinterest.com/*"],
  });
}
