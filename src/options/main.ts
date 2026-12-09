import {
  hasApiHostPermission,
  requestApiHostPermission,
  revokeAllApiHostPermissions,
} from "../shared/permissions.js";
import {
  buildOAuthAuthorizeUrl,
  ensureValidAccessToken,
  exchangeAuthCode,
  listBoards,
  parseOAuthCallbackUrl,
} from "../shared/pinterest-api.js";
import {
  clearAuthTokens,
  getAuthTokens,
  getCachedBoards,
  getSettings,
  saveAuthTokens,
  saveCachedBoards,
  saveSettings,
} from "../shared/storage.js";
import type { OpinSettings, PinMode, PinterestEnvironment } from "../shared/types.js";

function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el as T;
}

const els = {
  statusBanner: getElement<HTMLDivElement>("status-banner"),
  stripTracking: getElement<HTMLInputElement>("strip-tracking"),
  apiEnvironment: getElement<HTMLSelectElement>("api-environment"),
  includeSecretBoards: getElement<HTMLInputElement>("include-secret-boards"),
  redirectUri: getElement<HTMLInputElement>("redirect-uri"),
  copyRedirectBtn: getElement<HTMLButtonElement>("copy-redirect-btn"),
  appId: getElement<HTMLInputElement>("app-id"),
  appSecret: getElement<HTMLInputElement>("app-secret"),
  oauthConnectBtn: getElement<HTMLButtonElement>("oauth-connect-btn"),
  manualToken: getElement<HTMLInputElement>("manual-token"),
  saveTokenBtn: getElement<HTMLButtonElement>("save-token-btn"),
  connectionPill: getElement<HTMLSpanElement>("connection-pill"),
  connectionDetails: getElement<HTMLDivElement>("connection-details"),
  connectionSummary: getElement<HTMLParagraphElement>("connection-summary"),
  testConnectionBtn: getElement<HTMLButtonElement>("test-connection-btn"),
  disconnectBtn: getElement<HTMLButtonElement>("disconnect-btn"),
};

const modeRadios = Array.from(
  document.querySelectorAll<HTMLInputElement>('input[name="pin-mode"]'),
);

let currentSettings: OpinSettings;

function showBanner(type: "success" | "error", message: string): void {
  els.statusBanner.className = `banner banner-${type}`;
  els.statusBanner.textContent = message;
}

function generateOAuthState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function refreshConnectionStatus(): Promise<void> {
  const [tokens, cached, permitted] = await Promise.all([
    getAuthTokens(),
    getCachedBoards(),
    hasApiHostPermission(currentSettings.environment),
  ]);

  if (!tokens) {
    els.connectionPill.textContent = "Not Connected";
    els.connectionPill.className = "pill";
    els.connectionDetails.classList.add("hidden");
    return;
  }

  els.connectionPill.textContent = permitted ? "Connected" : "Permission Required";
  els.connectionPill.className = permitted ? "pill pill-connected" : "pill";
  els.connectionDetails.classList.remove("hidden");

  const method =
    tokens.tokenSource === "oauth" ? "OAuth 2.0 (auto-refresh)" : "Manual access token";
  const expiryText = tokens.expiresAt
    ? ` · Access token expires ${new Date(tokens.expiresAt).toLocaleDateString()}`
    : "";
  const boardCount = cached?.boards.length ?? 0;
  els.connectionSummary.textContent = `Connected via ${method} (${currentSettings.environment})${expiryText} · ${boardCount} cached board${boardCount === 1 ? "" : "s"}.`;
}

async function verifyAndCacheBoards(accessToken: string): Promise<number> {
  const boards = await listBoards({
    environment: currentSettings.environment,
    accessToken,
    includeSecretBoards: currentSettings.includeSecretBoards,
  });

  await saveCachedBoards({
    boards,
    fetchedAt: Date.now(),
    environment: currentSettings.environment,
  });

  return boards.length;
}

async function handleOAuthConnect(): Promise<void> {
  const appId = els.appId.value.trim();
  const appSecret = els.appSecret.value.trim();

  if (!appId || !appSecret) {
    showBanner("error", "Enter both your Pinterest App ID and App Secret first.");
    return;
  }

  currentSettings = await saveSettings({
    appId,
    appSecret,
    environment: els.apiEnvironment.value as PinterestEnvironment,
    includeSecretBoards: els.includeSecretBoards.checked,
  });

  const granted = await requestApiHostPermission(currentSettings.environment);
  if (!granted) {
    showBanner("error", "Host permission for Pinterest API was declined.");
    return;
  }

  els.oauthConnectBtn.disabled = true;
  try {
    const redirectUri = chrome.identity.getRedirectURL();
    const state = generateOAuthState();
    const authUrl = buildOAuthAuthorizeUrl({
      appId,
      redirectUri,
      state,
      includeSecretBoards: currentSettings.includeSecretBoards,
    });

    const callbackUrl = await chrome.identity.launchWebAuthFlow({
      url: authUrl,
      interactive: true,
    });

    if (!callbackUrl) {
      throw new Error("Pinterest authorization was cancelled.");
    }

    const parsed = parseOAuthCallbackUrl(callbackUrl);
    if (parsed.error) {
      throw new Error(parsed.errorDescription || parsed.error);
    }
    if (!parsed.code || parsed.state !== state) {
      throw new Error("Invalid OAuth callback response or state mismatch.");
    }

    const tokens = await exchangeAuthCode({
      environment: currentSettings.environment,
      appId,
      appSecret,
      code: parsed.code,
      redirectUri,
    });

    await saveAuthTokens(tokens);
    const boardCount = await verifyAndCacheBoards(tokens.accessToken);
    currentSettings = await saveSettings({ mode: "api_v5" });
    syncFormFromSettings();
    await refreshConnectionStatus();
    showBanner(
      "success",
      `Connected to Pinterest API v5 and loaded ${boardCount} board${boardCount === 1 ? "" : "s"}!`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "OAuth sign-in failed.";
    showBanner("error", message);
  } finally {
    els.oauthConnectBtn.disabled = false;
  }
}

async function handleManualTokenSave(): Promise<void> {
  const token = els.manualToken.value.trim();
  if (!token) {
    showBanner("error", "Paste a Pinterest API v5 access token first.");
    return;
  }

  currentSettings = await saveSettings({
    environment: els.apiEnvironment.value as PinterestEnvironment,
    includeSecretBoards: els.includeSecretBoards.checked,
  });

  const granted = await requestApiHostPermission(currentSettings.environment);
  if (!granted) {
    showBanner("error", "Host permission for Pinterest API was declined.");
    return;
  }

  els.saveTokenBtn.disabled = true;
  try {
    const boardCount = await verifyAndCacheBoards(token);
    await saveAuthTokens({
      accessToken: token,
      tokenSource: "manual",
    });
    els.manualToken.value = "";
    currentSettings = await saveSettings({ mode: "api_v5" });
    syncFormFromSettings();
    await refreshConnectionStatus();
    showBanner(
      "success",
      `Token verified! Loaded ${boardCount} board${boardCount === 1 ? "" : "s"}.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not verify access token.";
    showBanner("error", message);
  } finally {
    els.saveTokenBtn.disabled = false;
  }
}

async function handleTestConnection(): Promise<void> {
  els.testConnectionBtn.disabled = true;
  try {
    const granted = await requestApiHostPermission(currentSettings.environment);
    if (!granted) {
      showBanner("error", "Host permission for Pinterest API is required.");
      return;
    }

    const tokens = await getAuthTokens();
    if (!tokens) {
      showBanner("error", "No Pinterest token saved.");
      return;
    }

    const accessToken = await ensureValidAccessToken({
      tokens,
      environment: currentSettings.environment,
      appId: currentSettings.appId,
      appSecret: currentSettings.appSecret,
      onTokensRefreshed: saveAuthTokens,
    });

    const boardCount = await verifyAndCacheBoards(accessToken);
    await refreshConnectionStatus();
    showBanner(
      "success",
      `Connection healthy — refreshed ${boardCount} board${boardCount === 1 ? "" : "s"}.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connection test failed.";
    showBanner("error", message);
  } finally {
    els.testConnectionBtn.disabled = false;
  }
}

async function handleDisconnect(): Promise<void> {
  await clearAuthTokens();
  await revokeAllApiHostPermissions();
  currentSettings = await saveSettings({
    mode: "web_popup",
    appId: "",
    appSecret: "",
    defaultBoardId: "",
    recentBoardIds: [],
  });
  syncFormFromSettings();
  await refreshConnectionStatus();
  showBanner(
    "success",
    "Disconnected Pinterest API, cleared local credentials, and revoked API host permissions.",
  );
}

function syncFormFromSettings(): void {
  for (const radio of modeRadios) {
    radio.checked = radio.value === currentSettings.mode;
  }
  els.stripTracking.checked = currentSettings.stripTrackingParams;
  els.apiEnvironment.value = currentSettings.environment;
  els.includeSecretBoards.checked = currentSettings.includeSecretBoards;
  els.appId.value = currentSettings.appId;
  els.appSecret.value = currentSettings.appSecret;
}

function bindEvents(): void {
  for (const radio of modeRadios) {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      void (async () => {
        currentSettings = await saveSettings({ mode: radio.value as PinMode });
        showBanner("success", "Saved pinning mode.");
      })();
    });
  }

  els.stripTracking.addEventListener("change", () => {
    void (async () => {
      currentSettings = await saveSettings({ stripTrackingParams: els.stripTracking.checked });
      showBanner("success", "Updated URL privacy setting.");
    })();
  });

  els.apiEnvironment.addEventListener("change", () => {
    void (async () => {
      currentSettings = await saveSettings({
        environment: els.apiEnvironment.value as PinterestEnvironment,
      });
      await refreshConnectionStatus();
    })();
  });

  els.includeSecretBoards.addEventListener("change", () => {
    void (async () => {
      currentSettings = await saveSettings({
        includeSecretBoards: els.includeSecretBoards.checked,
      });
    })();
  });

  els.copyRedirectBtn.addEventListener("click", () => {
    void navigator.clipboard.writeText(els.redirectUri.value).then(() => {
      showBanner("success", "Copied Redirect URI to clipboard.");
    });
  });

  els.oauthConnectBtn.addEventListener("click", () => {
    void handleOAuthConnect();
  });

  els.saveTokenBtn.addEventListener("click", () => {
    void handleManualTokenSave();
  });

  els.testConnectionBtn.addEventListener("click", () => {
    void handleTestConnection();
  });

  els.disconnectBtn.addEventListener("click", () => {
    void handleDisconnect();
  });
}

async function init(): Promise<void> {
  currentSettings = await getSettings();
  els.redirectUri.value = chrome.identity.getRedirectURL();
  syncFormFromSettings();
  bindEvents();
  await refreshConnectionStatus();
}

void init();
