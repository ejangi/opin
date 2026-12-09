# Opin — Private Pinterest Pinner for Brave & Chrome

**Opin** is a lightweight, private Manifest V3 browser extension for Brave and Chrome that makes it fast to pin images and websites to Pinterest **without background tracking or browsing telemetry**.

Unlike the official Pinterest browser extension, Opin injects **zero** scripts into websites while you browse and never reads your browsing history or open tabs. It remains completely dormant until you explicitly click the Opin icon, press `Alt+Shift+P`, or use the right-click menu.

---

## Privacy Guarantees

| Capability                                         | Opin Behavior                                                                                                                                           |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Background website scripts (`content_scripts`)** | **None.** Zero code runs on webpages while you browse.                                                                                                  |
| **Page inspection (`activeTab` + `scripting`)**    | Granted **only** to the single active tab at the exact moment you click Opin or choose a right-click menu item.                                         |
| **Browsing history / tabs / cookies**              | **Not requested.** No `history`, `tabs`, `cookies`, `webRequest`, or `<all_urls>` permissions.                                                          |
| **Telemetry & analytics**                          | **Zero.** No analytics, no crash reporters, no third-party servers.                                                                                     |
| **URL tracker stripping**                          | Automatically removes `utm_*`, `fbclid`, `gclid`, `epik`, and other tracking parameters before pinning (toggleable in Settings).                        |
| **API host access (`optional_host_permissions`)**  | `api.pinterest.com` / `api-sandbox.pinterest.com` permission is requested **only** if you opt into Direct API v5 mode, and can be revoked in one click. |

---

## Features

- **Local visual image picker:** Click the Opin toolbar icon (or press `Alt+Shift+P`) to scan the active page locally for Open Graph images, Twitter cards, `<picture>` sources, and high-resolution page images.
- **Right-click quick pinning:** Right-click any image → **Pin image with Opin**, or right-click any page/link → **Pin page with Opin**.
- **Custom image URL & link editing:** Edit title, description, destination URL, or paste a custom image URL before pinning.
- **Two pinning modes:**
  1. **Pinterest Save Window (Default — Zero Setup):** Works immediately with any personal or business Pinterest account. Clicking **Choose Board on Pinterest →** opens Pinterest's native save popup with only the single URL and image you selected, where you pick your board and save.
  2. **Pinterest API v5 (Optional — In-Extension Board Picker):** Connect your own Pinterest Developer App to search boards, see recent boards first, create new public/secret boards inline, and pin directly inside the Opin popup.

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

### Zero-Setup Mode (Default)

1. Visit any webpage with an image or article you want to pin.
2. Click the **Opin** icon in your toolbar (or press `Alt+Shift+P`), or right-click an image and choose **Pin image with Opin**.
3. Pick an image from the grid, adjust the title/description/link if desired, and click **Choose Board on Pinterest →**.
4. Select your Pinterest board in Pinterest's save dialog and click **Save**.

Pinterest only ever sees the single URL and image you explicitly chose to pin.

### Optional: Connecting Pinterest API v5 (In-Extension Board Picker)

If you want to select and create boards directly inside the Opin popup without opening a Pinterest window:

1. Click the gear icon (**⚙**) in the Opin popup to open **Opin Settings**.
2. Create an app in the [Pinterest Developer Portal](https://developers.pinterest.com/) (requires a free Pinterest Business account).
3. Choose one of two connection methods in Opin Settings:
   - **Option A — OAuth 2.0 (Recommended, auto-refreshing tokens):**
     1. Copy the **Extension Redirect URI** shown in Opin Settings (`https://<your-extension-id>.chromiumapp.org/`).
     2. Add that Redirect URI in your Pinterest app's settings on the Developer Portal.
     3. Paste your **App ID** and **App Secret** into Opin Settings and click **Connect with Pinterest OAuth**.
   - **Option B — Direct Access Token:**
     1. Generate an access token in the Pinterest Developer Portal (**My Apps → Manage → Configure → Generate Access Token**).
     2. Paste the token into Opin Settings and click **Save & Verify**.

> **Note on Pinterest API Access Tiers:** New Pinterest Developer apps start on **Trial Access**, where pins created through the API are visible only to your own account (sandbox entities) until you apply for **Standard Access**. For private personal bookmarking that may already be ideal; if you want public pins without applying for Standard Access, stick with Opin's default **Pinterest Save Window** mode (or use the _"Open Pinterest Save Window instead"_ link at the bottom of the popup anytime).

To disconnect API mode at any time, click **Disconnect & Revoke API Access** in Opin Settings — this clears all locally stored tokens/credentials and revokes browser host permissions for `api.pinterest.com`.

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
