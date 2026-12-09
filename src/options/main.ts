import { getSettings, saveSettings } from "../shared/storage.js";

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
};

function showBanner(type: "success" | "error", message: string): void {
  els.statusBanner.className = `banner banner-${type}`;
  els.statusBanner.textContent = message;
}

async function init(): Promise<void> {
  const settings = await getSettings();
  els.stripTracking.checked = settings.stripTrackingParams;

  els.stripTracking.addEventListener("change", () => {
    void (async () => {
      await saveSettings({ stripTrackingParams: els.stripTracking.checked });
      showBanner("success", "Updated URL privacy setting.");
    })();
  });
}

void init();
