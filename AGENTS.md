# AGENTS.md — Maintainer & Agent Guide for Opin

This document provides architecture, invariants, tooling, and conventions for AI agents and human contributors working on **Opin**.

## Mission & Non-Negotiable Privacy Invariants

Opin exists specifically so users can pin images and websites to Pinterest **without** background tracking or browsing-history telemetry. Every change MUST preserve these invariants (also enforced by `tests/manifest-privacy.test.ts`):

1. **Zero `content_scripts` in `public/manifest.json`.** Never inject scripts passively on page load. DOM extraction runs strictly on-demand via `chrome.scripting.executeScript` after an explicit user click (`activeTab`).
2. **No broad or tracking permissions.** Never add `tabs`, `history`, `cookies`, `webRequest`, `webNavigation`, `browsingData`, `host_permissions`, or `<all_urls>`.
3. **Host permissions remain optional and narrowly scoped.** `optional_host_permissions` may only include `https://api.pinterest.com/*` and `https://api-sandbox.pinterest.com/*`, requested only on user action in Options.
4. **Zero telemetry or third-party endpoints.** Never send data anywhere except `www.pinterest.com` (Save Window) or `api[-sandbox].pinterest.com` (opt-in API v5), and only in direct response to explicit user intent.
5. **No `chrome.storage.sync` for credentials.** Tokens, App ID/Secret, and cached boards belong strictly in `chrome.storage.local`; right-click context drafts belong in ephemeral `chrome.storage.session` and are deleted immediately upon read.

## Tech Stack

- **Language:** TypeScript 7 (`typescript@^7.0.2`, native Go `tsc` compiler) with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`.
- **Bundler:** Vite 8 (`vite@^8.4.2`, Rolldown-powered) building Manifest V3 entries (`popup.html`, `options.html`, `src/background/index.ts`) into `dist/`.
- **Testing:** Vitest 5 (`vitest@^5.1.2`).
- **Linting & Formatting:** Biome 2 (`@biomejs/biome@^2.6.10`). Do not add ESLint plugins that depend on TypeScript's deprecated JS programmatic API.
- **Runtime:** Plain TypeScript + CSS (no UI framework) to keep popup startup instant and bundle size tiny.

## Repository Layout

```text
public/
  manifest.json            # MV3 extension manifest (copied verbatim to dist/)
  icons/                   # Generated 16/32/48/128px PNG icons
scripts/
  generate-icons.mjs       # Zero-dependency PNG icon generator
src/
  background/
    index.ts               # MV3 service worker (context menus only; zero background polling)
  popup/
    main.ts                # Pin picker popup (handles both toolbar click & ?source=context)
    styles.css             # Light/dark popup styles
  options/
    main.ts                # Settings page (mode toggle, tracker stripping, OAuth & manual token)
    styles.css             # Light/dark options page styles
  shared/
    types.ts               # Shared domain types and defaults
    url-sanitizer.ts       # Tracking param stripper & Pinterest web save URL builder
    page-extractor.ts      # Self-contained DOM extractor + pure image ranking/deduplication
    storage.ts             # Typed chrome.storage.local & chrome.storage.session helpers
    permissions.ts         # Optional host permission helpers for Pinterest API origins
    pinterest-api.ts       # Injectable Pinterest API v5 & OAuth client
tests/
  manifest-privacy.test.ts # Automated guardrails against privacy regressions
  page-extractor.test.ts   # Image ranking & deduplication tests
  pinterest-api.test.ts    # OAuth, token rotation, boards pagination, pins creation tests
  url-sanitizer.test.ts    # URL validation & tracker-stripping tests
popup.html                 # Vite entry HTML for toolbar/context popup
options.html               # Vite entry HTML for extension settings page
```

## Critical Implementation Details

### 1. `extractPageMediaInTab` Must Stay 100% Self-Contained

`src/shared/page-extractor.ts` exports `extractPageMediaInTab()`, which is passed to `chrome.scripting.executeScript({ target: { tabId }, func: extractPageMediaInTab })`.

- Chrome serializes `func` via `.toString()` and executes it in the page context.
- **Never** reference module-level constants, imports, or helper functions from inside `extractPageMediaInTab()`. Keep all helpers and constants scoped inside its function body.
- After modifying `extractPageMediaInTab()`, verify the built bundle in `dist/assets/` still has no outer-scope references inside the serialized function.

### 2. Pinterest API v5 Behavior to Preserve

- **Rotating refresh tokens:** `POST /v5/oauth/token` with `grant_type=refresh_token` returns a new `refresh_token` and invalidates the old one. Always persist the rotated token pair atomically before using the new access token (`ensureValidAccessToken` handles this via `onTokensRefreshed`).
- **Continuous refresh:** Always send `continuous_refresh=true` during `authorization_code` exchange for compatibility with older Pinterest apps.
- **Sandbox board pagination quirk:** `GET /v5/boards` in Sandbox can return an empty `items` array alongside a non-null `bookmark`. `listBoards()` must continue paging while `bookmark` is truthy (with a page cap to avoid infinite loops).
- **Field limits:** Enforce `title <= 100`, `description <= 800`, `alt_text <= 500`, `link <= 2048` characters.
- **Image source types:** Support both `image_url` (standard HTTP/HTTPS URLs) and `image_base64` (for `data:image/jpeg;base64,...` and `data:image/png;base64,...`).

### 3. Referrer Hygiene

Image thumbnails rendered in `src/popup/main.ts` MUST set `referrerPolicy = "no-referrer"` so third-party image hosts never receive extension referrer headers.

## Verification Workflow

Before committing any change, always run:

```bash
npm run verify
```

This runs, in order:

1. `npm run typecheck` (`tsc --noEmit` via TypeScript 7)
2. `npm run lint` (`biome check .`)
3. `npm run test` (`vitest run`)
4. `npm run build` (`tsc --noEmit && vite build`)

If you change `scripts/generate-icons.mjs`, regenerate icons with `npm run icons` and commit the updated PNGs under `public/icons/`.

## Commit Conventions

Use concise [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`) and keep commits focused by logical unit of change.
