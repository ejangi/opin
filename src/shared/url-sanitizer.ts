const TRACKING_PARAM_EXACT = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "yclid",
  "ttclid",
  "twclid",
  "epik",
  "mc_cid",
  "mc_eid",
  "igshid",
  "igsh",
  "si",
  "ref_src",
  "ref_url",
  "spm",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "vero_id",
  "oly_enc_id",
  "oly_anon_id",
  "wickedid",
  "s_cid",
]);

const TRACKING_PARAM_PREFIXES = ["utm_", "hsa_", "ga_", "pk_", "mtm_"];

export function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isTrackingParam(paramName: string): boolean {
  const normalized = paramName.toLowerCase();
  if (TRACKING_PARAM_EXACT.has(normalized)) {
    return true;
  }
  return TRACKING_PARAM_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function sanitizeUrl(rawUrl: string, stripTracking: boolean): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "";
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return trimmed;
  }

  if (!stripTracking) {
    return parsed.toString();
  }

  const keysToDelete: string[] = [];
  for (const key of parsed.searchParams.keys()) {
    if (isTrackingParam(key)) {
      keysToDelete.push(key);
    }
  }

  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }

  return parsed.toString();
}

export interface PinterestWebSaveParams {
  url: string;
  media?: string;
  description?: string;
}

export function buildPinterestWebSaveUrl(params: PinterestWebSaveParams): string {
  const endpoint = new URL("https://www.pinterest.com/pin/create/button/");
  endpoint.searchParams.set("url", params.url);

  if (params.media?.trim()) {
    endpoint.searchParams.set("media", params.media.trim());
  }

  if (params.description?.trim()) {
    endpoint.searchParams.set("description", params.description.trim());
  }

  return endpoint.toString();
}

export function buildPinPermalink(pinId: string): string {
  return `https://www.pinterest.com/pin/${encodeURIComponent(pinId)}/`;
}
