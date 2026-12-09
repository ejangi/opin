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

const MAX_WEB_SAVE_DESCRIPTION_LENGTH = 500;

export function buildPinterestWebSaveUrl(params: PinterestWebSaveParams): string {
  const queryParts: string[] = [`url=${encodeURIComponent(params.url)}`];

  if (params.media?.trim()) {
    queryParts.push(`media=${encodeURIComponent(params.media.trim())}`);
  }

  const trimmedDescription = params.description?.trim();
  if (trimmedDescription) {
    const capped =
      trimmedDescription.length > MAX_WEB_SAVE_DESCRIPTION_LENGTH
        ? trimmedDescription.slice(0, MAX_WEB_SAVE_DESCRIPTION_LENGTH)
        : trimmedDescription;
    queryParts.push(`description=${encodeURIComponent(capped)}`);
  }

  return `https://www.pinterest.com/pin/create/button/?${queryParts.join("&")}`;
}
