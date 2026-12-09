export type PinMode = "web_popup" | "api_v5";

export type PinterestEnvironment = "production" | "sandbox";

export type BoardPrivacy = "PUBLIC" | "PROTECTED" | "SECRET";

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
  createdAt: number;
}

export interface PinterestBoard {
  id: string;
  name: string;
  description: string;
  privacy: BoardPrivacy;
  pinCount?: number;
  ownerUsername?: string;
}

export interface PinterestAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  refreshTokenExpiresAt?: number;
  scopes?: string[];
  tokenSource: "oauth" | "manual";
}

export interface OpinSettings {
  mode: PinMode;
  stripTrackingParams: boolean;
  environment: PinterestEnvironment;
  appId: string;
  appSecret: string;
  includeSecretBoards: boolean;
  recentBoardIds: string[];
  defaultBoardId: string;
}

export interface CreatePinInput {
  boardId: string;
  title?: string;
  description?: string;
  link?: string;
  altText?: string;
  imageUrl: string;
}

export interface CreatedPin {
  id: string;
  boardId: string;
  title?: string;
  link?: string;
}

export interface CachedBoards {
  boards: PinterestBoard[];
  fetchedAt: number;
  environment: PinterestEnvironment;
}

export const DEFAULT_SETTINGS: OpinSettings = {
  mode: "web_popup",
  stripTrackingParams: true,
  environment: "production",
  appId: "",
  appSecret: "",
  includeSecretBoards: true,
  recentBoardIds: [],
  defaultBoardId: "",
};
