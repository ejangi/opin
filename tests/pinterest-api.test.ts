import { describe, expect, it, vi } from "vitest";
import {
  buildOAuthAuthorizeUrl,
  createBoard,
  createPin,
  ensureValidAccessToken,
  exchangeAuthCode,
  listBoards,
  type PinterestApiError,
  parseDataImageUri,
  parseOAuthCallbackUrl,
} from "../src/shared/pinterest-api.js";
import type { PinterestAuthTokens } from "../src/shared/types.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("pinterest-api", () => {
  it("builds OAuth authorize URL with expected scopes", () => {
    const url = new URL(
      buildOAuthAuthorizeUrl({
        appId: "12345",
        redirectUri: "https://ext.chromiumapp.org/",
        state: "csrf-state",
        includeSecretBoards: true,
      }),
    );

    expect(url.origin).toBe("https://www.pinterest.com");
    expect(url.pathname).toBe("/oauth/");
    expect(url.searchParams.get("client_id")).toBe("12345");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("csrf-state");
    expect(url.searchParams.get("scope")).toContain("boards:read_secret");
    expect(url.searchParams.get("scope")).toContain("pins:write");
  });

  it("parses OAuth callback URLs for both code and error states", () => {
    expect(parseOAuthCallbackUrl("https://ext.chromiumapp.org/?code=abc123&state=xyz")).toEqual({
      code: "abc123",
      state: "xyz",
    });

    expect(
      parseOAuthCallbackUrl(
        "https://ext.chromiumapp.org/?error=access_denied&error_description=User+denied",
      ),
    ).toEqual({
      error: "access_denied",
      errorDescription: "User denied",
    });
  });

  it("exchanges auth code with Basic auth and continuous_refresh=true", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        access_token: "pina_new",
        refresh_token: "pinr_new",
        expires_in: 3600,
        refresh_token_expires_in: 86400,
        scope: "boards:read pins:write",
      }),
    );

    const tokens = await exchangeAuthCode({
      environment: "production",
      appId: "app1",
      appSecret: "sec2",
      code: "auth-code",
      redirectUri: "https://ext.chromiumapp.org/",
      fetchFn: fetchMock,
      nowMs: 1_000_000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] ?? [];
    expect(requestUrl).toBe("https://api.pinterest.com/v5/oauth/token");
    expect(requestInit?.method).toBe("POST");
    expect(new Headers(requestInit?.headers).get("Authorization")).toBe(
      `Basic ${btoa("app1:sec2")}`,
    );
    expect(String(requestInit?.body)).toContain("grant_type=authorization_code");
    expect(String(requestInit?.body)).toContain("continuous_refresh=true");

    expect(tokens).toEqual({
      accessToken: "pina_new",
      refreshToken: "pinr_new",
      expiresAt: 1_000_000 + 3_600_000,
      refreshTokenExpiresAt: 1_000_000 + 86_400_000,
      scopes: ["boards:read", "pins:write"],
      tokenSource: "oauth",
    });
  });

  it("rotates and persists refresh tokens when access token is expiring", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        access_token: "pina_rotated",
        refresh_token: "pinr_rotated",
        expires_in: 7200,
      }),
    );
    const onRefreshed = vi.fn<(tokens: PinterestAuthTokens) => Promise<void>>().mockResolvedValue();

    const token = await ensureValidAccessToken({
      tokens: {
        accessToken: "pina_old",
        refreshToken: "pinr_old",
        expiresAt: 100_000,
        tokenSource: "oauth",
      },
      environment: "sandbox",
      appId: "app1",
      appSecret: "sec2",
      onTokensRefreshed: onRefreshed,
      fetchFn: fetchMock,
      nowMs: 99_000,
    });

    expect(token).toBe("pina_rotated");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api-sandbox.pinterest.com/v5/oauth/token");
    expect(onRefreshed).toHaveBeenCalledWith({
      accessToken: "pina_rotated",
      refreshToken: "pinr_rotated",
      expiresAt: 99_000 + 7_200_000,
      tokenSource: "oauth",
    });
  });

  it("paginates boards across bookmarks including empty sandbox pages", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ items: [], bookmark: "cursor-2" }))
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            { id: "1", name: "Design", privacy: "PUBLIC", pin_count: 12 },
            { id: "2", name: "Private Ideas", privacy: "SECRET", pin_count: 3 },
          ],
          bookmark: null,
        }),
      );

    const boards = await listBoards({
      environment: "sandbox",
      accessToken: "token",
      includeSecretBoards: true,
      fetchFn: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(boards).toEqual([
      { id: "1", name: "Design", description: "", privacy: "PUBLIC", pinCount: 12 },
      { id: "2", name: "Private Ideas", description: "", privacy: "SECRET", pinCount: 3 },
    ]);
  });

  it("creates a new board with privacy setting", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        id: "99",
        name: "Architecture",
        description: "Brutalist concrete",
        privacy: "SECRET",
      }),
    );

    const board = await createBoard({
      environment: "production",
      accessToken: "token",
      name: "Architecture",
      description: "Brutalist concrete",
      privacy: "SECRET",
      fetchFn: fetchMock,
    });

    expect(board.id).toBe("99");
    expect(board.privacy).toBe("SECRET");
  });

  it("creates pins with image_url and enforces max field lengths", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ id: "pin-777", board_id: "board-1" }));

    const created = await createPin({
      environment: "production",
      accessToken: "token",
      pin: {
        boardId: "board-1",
        imageUrl: "https://example.com/pic.jpg",
        title: "T".repeat(150),
        description: "D".repeat(900),
        link: "https://example.com/post",
      },
      fetchFn: fetchMock,
    });

    expect(created).toEqual({ id: "pin-777", boardId: "board-1" });
    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.title).toHaveLength(100);
    expect(sentBody.description).toHaveLength(800);
    expect(sentBody.media_source).toEqual({
      source_type: "image_url",
      url: "https://example.com/pic.jpg",
      is_standard: true,
    });
  });

  it("uses image_base64 media_source for data URI images and surfaces API errors", async () => {
    expect(parseDataImageUri("data:image/png;base64,iVBORw0KGgo=")).toEqual({
      contentType: "image/png",
      data: "iVBORw0KGgo=",
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ code: 403, message: "Board write denied" }, 403));

    await expect(
      createPin({
        environment: "production",
        accessToken: "token",
        pin: {
          boardId: "board-1",
          imageUrl: "data:image/jpeg;base64,/9j/4AAQ",
        },
        fetchFn: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "PinterestApiError",
      status: 403,
      apiCode: 403,
      message: "Board write denied",
    } satisfies Partial<PinterestApiError>);

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.media_source).toEqual({
      source_type: "image_base64",
      content_type: "image/jpeg",
      data: "/9j/4AAQ",
      is_standard: true,
    });
  });
});
