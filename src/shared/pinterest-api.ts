import type {
  BoardPrivacy,
  CreatedPin,
  CreatePinInput,
  PinterestAuthTokens,
  PinterestBoard,
  PinterestEnvironment,
} from "./types.js";

const PROD_API_BASE = "https://api.pinterest.com/v5";
const SANDBOX_API_BASE = "https://api-sandbox.pinterest.com/v5";
const OAUTH_AUTHORIZE_URL = "https://www.pinterest.com/oauth/";

const REFRESH_BUFFER_MS = 5 * 60 * 1000;
const MAX_BOARD_PAGES = 20;

export class PinterestApiError extends Error {
  readonly status: number;
  readonly apiCode?: number;

  constructor(message: string, status: number, apiCode?: number) {
    super(message);
    this.name = "PinterestApiError";
    this.status = status;
    if (apiCode !== undefined) {
      this.apiCode = apiCode;
    }
  }
}

export function getApiBaseUrl(environment: PinterestEnvironment): string {
  return environment === "sandbox" ? SANDBOX_API_BASE : PROD_API_BASE;
}

export function getRequiredScopes(includeSecretBoards: boolean): string[] {
  const scopes = ["boards:read", "boards:write", "pins:read", "pins:write"];
  if (includeSecretBoards) {
    scopes.push(
      "boards:read_secret",
      "boards:write_secret",
      "pins:read_secret",
      "pins:write_secret",
    );
  }
  return scopes;
}

export interface OAuthAuthorizeParams {
  appId: string;
  redirectUri: string;
  state: string;
  includeSecretBoards: boolean;
}

export function buildOAuthAuthorizeUrl(params: OAuthAuthorizeParams): string {
  const url = new URL(OAUTH_AUTHORIZE_URL);
  url.searchParams.set("client_id", params.appId.trim());
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", getRequiredScopes(params.includeSecretBoards).join(","));
  url.searchParams.set("state", params.state);
  return url.toString();
}

export interface ParsedOAuthCallback {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

export function parseOAuthCallbackUrl(callbackUrl: string): ParsedOAuthCallback {
  const parsed = new URL(callbackUrl);
  const result: ParsedOAuthCallback = {};
  const code = parsed.searchParams.get("code");
  const state = parsed.searchParams.get("state");
  const error = parsed.searchParams.get("error");
  const errorDescription = parsed.searchParams.get("error_description");

  if (code) result.code = code;
  if (state) result.state = state;
  if (error) result.error = error;
  if (errorDescription) result.errorDescription = errorDescription;
  return result;
}

interface RawTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
  scope?: string;
}

interface RawErrorBody {
  code?: number;
  message?: string;
}

function encodeBasicAuth(appId: string, appSecret: string): string {
  return `Basic ${btoa(`${appId.trim()}:${appSecret.trim()}`)}`;
}

async function parseErrorResponse(response: Response): Promise<PinterestApiError> {
  let message = `Pinterest API request failed (HTTP ${response.status})`;
  let apiCode: number | undefined;

  try {
    const data = (await response.json()) as RawErrorBody;
    if (typeof data.message === "string" && data.message.trim()) {
      message = data.message.trim();
    }
    if (typeof data.code === "number") {
      apiCode = data.code;
    }
  } catch {
    // Ignore JSON parse failures on non-JSON error bodies
  }

  return new PinterestApiError(message, response.status, apiCode);
}

function mapTokenResponse(raw: RawTokenResponse, nowMs: number): PinterestAuthTokens {
  const tokens: PinterestAuthTokens = {
    accessToken: raw.access_token,
    tokenSource: "oauth",
  };
  if (raw.refresh_token) {
    tokens.refreshToken = raw.refresh_token;
  }
  if (typeof raw.expires_in === "number" && Number.isFinite(raw.expires_in)) {
    tokens.expiresAt = nowMs + raw.expires_in * 1000;
  }
  if (
    typeof raw.refresh_token_expires_in === "number" &&
    Number.isFinite(raw.refresh_token_expires_in)
  ) {
    tokens.refreshTokenExpiresAt = nowMs + raw.refresh_token_expires_in * 1000;
  }
  if (raw.scope) {
    tokens.scopes = raw.scope.split(/\s+/).filter(Boolean);
  }
  return tokens;
}

export interface ExchangeAuthCodeParams {
  environment: PinterestEnvironment;
  appId: string;
  appSecret: string;
  code: string;
  redirectUri: string;
  fetchFn?: typeof fetch;
  nowMs?: number;
}

export async function exchangeAuthCode(
  params: ExchangeAuthCodeParams,
): Promise<PinterestAuthTokens> {
  const fetchFn = params.fetchFn ?? fetch;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    continuous_refresh: "true",
  });

  const response = await fetchFn(`${getApiBaseUrl(params.environment)}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: encodeBasicAuth(params.appId, params.appSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const raw = (await response.json()) as RawTokenResponse;
  return mapTokenResponse(raw, params.nowMs ?? Date.now());
}

export interface RefreshAccessTokenParams {
  environment: PinterestEnvironment;
  appId: string;
  appSecret: string;
  refreshToken: string;
  fetchFn?: typeof fetch;
  nowMs?: number;
}

export async function refreshAccessToken(
  params: RefreshAccessTokenParams,
): Promise<PinterestAuthTokens> {
  const fetchFn = params.fetchFn ?? fetch;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: params.refreshToken,
  });

  const response = await fetchFn(`${getApiBaseUrl(params.environment)}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: encodeBasicAuth(params.appId, params.appSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const raw = (await response.json()) as RawTokenResponse;
  const next = mapTokenResponse(raw, params.nowMs ?? Date.now());
  // Preserve existing refresh token only if Pinterest did not return a rotated one
  if (!next.refreshToken) {
    next.refreshToken = params.refreshToken;
  }
  return next;
}

export interface EnsureTokenParams {
  tokens: PinterestAuthTokens;
  environment: PinterestEnvironment;
  appId: string;
  appSecret: string;
  onTokensRefreshed: (tokens: PinterestAuthTokens) => Promise<void>;
  fetchFn?: typeof fetch;
  nowMs?: number;
}

export async function ensureValidAccessToken(params: EnsureTokenParams): Promise<string> {
  const now = params.nowMs ?? Date.now();
  const isExpired =
    params.tokens.expiresAt !== undefined && now >= params.tokens.expiresAt - REFRESH_BUFFER_MS;

  if (!isExpired) {
    return params.tokens.accessToken;
  }

  if (
    params.tokens.tokenSource !== "oauth" ||
    !params.tokens.refreshToken ||
    !params.appId.trim() ||
    !params.appSecret.trim()
  ) {
    throw new PinterestApiError(
      "Your Pinterest access token has expired. Please reconnect in Opin Settings.",
      401,
    );
  }

  const refreshed = await refreshAccessToken({
    environment: params.environment,
    appId: params.appId,
    appSecret: params.appSecret,
    refreshToken: params.tokens.refreshToken,
    ...(params.fetchFn ? { fetchFn: params.fetchFn } : {}),
    nowMs: now,
  });

  await params.onTokensRefreshed(refreshed);
  return refreshed.accessToken;
}

interface RawBoard {
  id: string;
  name: string;
  description?: string | null;
  privacy?: BoardPrivacy;
  pin_count?: number;
  owner?: { username?: string };
}

interface RawBoardListResponse {
  items?: RawBoard[];
  bookmark?: string | null;
}

function mapBoard(raw: RawBoard): PinterestBoard {
  const board: PinterestBoard = {
    id: raw.id,
    name: raw.name,
    description: raw.description ?? "",
    privacy: raw.privacy ?? "PUBLIC",
  };
  if (typeof raw.pin_count === "number") {
    board.pinCount = raw.pin_count;
  }
  if (raw.owner?.username) {
    board.ownerUsername = raw.owner.username;
  }
  return board;
}

export interface ListBoardsParams {
  environment: PinterestEnvironment;
  accessToken: string;
  includeSecretBoards: boolean;
  fetchFn?: typeof fetch;
}

export async function listBoards(params: ListBoardsParams): Promise<PinterestBoard[]> {
  const fetchFn = params.fetchFn ?? fetch;
  const boards: PinterestBoard[] = [];
  const seenIds = new Set<string>();
  let bookmark: string | undefined;

  for (let page = 0; page < MAX_BOARD_PAGES; page += 1) {
    const url = new URL(`${getApiBaseUrl(params.environment)}/boards`);
    url.searchParams.set("page_size", "250");
    url.searchParams.set("privacy", params.includeSecretBoards ? "ALL" : "PUBLIC");
    if (bookmark) {
      url.searchParams.set("bookmark", bookmark);
    }

    const response = await fetchFn(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    const data = (await response.json()) as RawBoardListResponse;
    for (const item of data.items ?? []) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        boards.push(mapBoard(item));
      }
    }

    if (!data.bookmark) {
      break;
    }
    bookmark = data.bookmark;
  }

  return boards;
}

export interface CreateBoardParams {
  environment: PinterestEnvironment;
  accessToken: string;
  name: string;
  description?: string;
  privacy: Exclude<BoardPrivacy, "PROTECTED">;
  fetchFn?: typeof fetch;
}

export async function createBoard(params: CreateBoardParams): Promise<PinterestBoard> {
  const fetchFn = params.fetchFn ?? fetch;
  const payload: {
    name: string;
    privacy: Exclude<BoardPrivacy, "PROTECTED">;
    description?: string;
  } = {
    name: params.name.trim(),
    privacy: params.privacy,
  };
  if (params.description?.trim()) {
    payload.description = params.description.trim();
  }

  const response = await fetchFn(`${getApiBaseUrl(params.environment)}/boards`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const raw = (await response.json()) as RawBoard;
  return mapBoard(raw);
}

export interface ParsedDataImage {
  contentType: "image/jpeg" | "image/png";
  data: string;
}

export function parseDataImageUri(url: string): ParsedDataImage | null {
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/i.exec(url.trim());
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const contentType = match[1].toLowerCase() as "image/jpeg" | "image/png";
  const data = match[2].replace(/\s+/g, "");
  return { contentType, data };
}

function truncateText(value: string | undefined, maxLength: number): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.length <= maxLength ? trimmed : trimmed.slice(0, maxLength);
}

interface RawPinResponse {
  id: string;
  board_id?: string;
  title?: string;
  link?: string;
}

export interface CreatePinParams {
  environment: PinterestEnvironment;
  accessToken: string;
  pin: CreatePinInput;
  fetchFn?: typeof fetch;
}

export async function createPin(params: CreatePinParams): Promise<CreatedPin> {
  const fetchFn = params.fetchFn ?? fetch;
  const parsedDataUri = parseDataImageUri(params.pin.imageUrl);

  const mediaSource = parsedDataUri
    ? {
        source_type: "image_base64" as const,
        content_type: parsedDataUri.contentType,
        data: parsedDataUri.data,
        is_standard: true,
      }
    : {
        source_type: "image_url" as const,
        url: params.pin.imageUrl.trim(),
        is_standard: true,
      };

  const payload: {
    board_id: string;
    media_source: typeof mediaSource;
    title?: string;
    description?: string;
    alt_text?: string;
    link?: string;
  } = {
    board_id: params.pin.boardId,
    media_source: mediaSource,
  };

  const title = truncateText(params.pin.title, 100);
  const description = truncateText(params.pin.description, 800);
  const altText = truncateText(params.pin.altText, 500);
  const link = truncateText(params.pin.link, 2048);

  if (title) payload.title = title;
  if (description) payload.description = description;
  if (altText) payload.alt_text = altText;
  if (link) payload.link = link;

  const response = await fetchFn(`${getApiBaseUrl(params.environment)}/pins`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const raw = (await response.json()) as RawPinResponse;
  const created: CreatedPin = {
    id: raw.id,
    boardId: raw.board_id ?? params.pin.boardId,
  };
  if (raw.title) created.title = raw.title;
  if (raw.link) created.link = raw.link;
  return created;
}
