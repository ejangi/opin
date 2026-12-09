export type ImageSource = "context" | "og" | "twitter" | "picture" | "img" | "custom";

export interface ImageCandidate {
  url: string;
  alt: string;
  width: number;
  height: number;
  source: ImageSource;
}

export interface ExtractedPageMedia {
  pageUrl: string;
  canonicalUrl: string;
  title: string;
  description: string;
  images: ImageCandidate[];
}

export interface PendingPinDraft {
  extracted: ExtractedPageMedia;
  selectedImageUrl?: string;
  sourceWindowId?: number;
  createdAt: number;
}

export interface OpinSettings {
  stripTrackingParams: boolean;
}

export const DEFAULT_SETTINGS: OpinSettings = {
  stripTrackingParams: true,
};
