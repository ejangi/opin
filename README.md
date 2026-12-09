# Opin — Private Pinterest Pinner for Brave & Chrome

**Opin** is a lightweight, private Manifest V3 browser extension for Brave and Chrome that makes it fast to pin images and websites to Pinterest **without background tracking or browsing telemetry**.

Unlike the official Pinterest browser extension, Opin injects **zero** scripts into websites while you browse, requests **zero** host permissions, and never reads your browsing history or open tabs. It remains completely dormant until you explicitly click the Opin icon, press `Alt+Shift+P`, or use the right-click menu.

---

## Privacy Guarantees

| Capability                                         | Opin Behavior                                                                                                                    |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| **Background website scripts (`content_scripts`)** | **None.** Zero code runs on webpages while you browse.                                                                           |
| **Page inspection (`activeTab` + `scripting`)**    | Granted **only** to the single active tab at the exact moment you click Opin or choose a right-click menu item.                  |
| **Host permissions**                               | **None.** Zero `host_permissions` or `optional_host_permissions` — Opin never makes background network requests.                 |
| **Browsing history / tabs / cookies / identity**   | **Not requested.** No `history`, `tabs`, `cookies`, `identity`, `webRequest`, or `<all_urls>` permissions.                       |
| **Telemetry & analytics**                          | **Zero.** No analytics, no crash reporters, no third-party servers.                                                              |
| **URL tracker stripping**                          | Automatically removes `utm_*`, `fbclid`, `gclid`, `epik`, and other tracking parameters before pinning (toggleable in Settings). |

---

## Features

- **Zero setup:** Works immediately with any personal or business Pinterest account — no developer app or API keys required.
- **Local visual image picker:** Click the Opin toolbar icon (or press `Alt+Shift+P`) to scan the active page locally for Open Graph images, Twitter cards, `<picture>` sources, and high-resolution page images.
- **Right-click quick pinning:** Right-click any image → **Pin image with Opin**, or right-click any page/link → **Pin page with Opin**.
- **Custom image URL & link editing:** Edit title, description, destination URL, or paste a custom image URL before pinning.
- **Full-width Pinterest board picker in a new tab:** Clicking **Choose Board on Pinterest →** opens Pinterest's native save page in a new browser tab with only the single URL and image you explicitly selected.

---

## Install in Brave or Chrome (Unpacked)

### Prerequisites

- Node.js 22+ (tested on Node 24)

### Build & Load

```bash
npm install
npm run build
```

1. Open **`brave://extensions`** (in Brave) or **`chrome://extensions`** (in Chrome).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the **`dist/`** directory in this repository.
4. _(Optional)_ Pin Opin to your browser toolbar so it is always one click away.

---

## Usage

1. Visit any webpage with an image or article you want to pin.
2. Click the **Opin** icon in your toolbar (or press `Alt+Shift+P`), or right-click an image and choose **Pin image with Opin**.
3. Pick an image from the grid, adjust the title/description/link if desired, and click **Choose Board on Pinterest →**.
4. A new browser tab opens directly to Pinterest's save screen where you pick your board and click **Save**.

Pinterest only ever sees the single URL and image you explicitly chose to pin.

---

## Development

```bash
npm run dev        # Watch & rebuild dist/ on file changes
npm run typecheck  # TypeScript 7 (tsc --noEmit)
npm run lint       # Biome check
npm run lint:fix   # Biome auto-fix & format
npm run test       # Vitest unit tests
npm run icons      # Regenerate PNG icons in public/icons/
npm run verify     # Run typecheck + lint + test + build
```

After rebuilding (`npm run build`), click the reload icon on the Opin card in `brave://extensions` to load the updated bundle.
