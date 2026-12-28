/**
 * Client-side Microsoft OneDrive OAuth 2.0 PKCE authentication.
 *
 * Uses pure Web Crypto PKCE with redirect flow (no popups, no client secrets,
 * no backend server) so it works reliably on desktop browsers and installed
 * iOS/Android PWAs. Tokens live only in localStorage and are never logged or
 * included in JSON library backups.
 */

import type { StorageLike } from "./onedrive-tombstones";

export const MS_AUTH_AUTHORITY = "https://login.microsoftonline.com/common/oauth2/v2.0";
export const MS_AUTHORIZE_URL = `${MS_AUTH_AUTHORITY}/authorize`;
export const MS_TOKEN_URL = `${MS_AUTH_AUTHORITY}/token`;
export const ONEDRIVE_SCOPES = ["User.Read", "Files.ReadWrite", "offline_access"] as const;
export const DEFAULT_SYNC_FOLDER = "Sketchnote Library";

export const CONFIG_STORAGE_KEY = "sketchnote-library.onedrive.config.v1";
export const SESSION_STORAGE_KEY = "sketchnote-library.onedrive.session.v1";
export const PENDING_AUTH_KEY = "sketchnote-library.onedrive.pkce.v1";

/** Refresh tokens when less than 60 seconds remain before expiry. */
const TOKEN_EXPIRY_BUFFER_MS = 60_000;

export interface OneDriveConfig {
  /** Optional user-entered Azure SPA Client ID (used when NEXT_PUBLIC_ONEDRIVE_CLIENT_ID is unset). */
  customClientId: string;
  /** Folder path inside OneDrive root used for two-way sync and inbox imports. */
  syncFolder: string;
  /** ISO timestamp of the last successful sync, if any. */
  lastSyncAt: string | null;
  /**
   * Automatic OneDrive sync. Optional so v1 configs stay valid.
   * `undefined` means on.
   */
  autoSync?: boolean;
}

export interface OneDriveAccount {
  displayName: string;
  email: string;
}

export interface OneDriveSession {
  accessToken: string;
  refreshToken?: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  clientId: string;
  account?: OneDriveAccount;
}

export interface PendingPkceAuth {
  verifier: string;
  state: string;
  clientId: string;
  redirectUri: string;
  createdAt: number;
}

export type OAuthCallbackResult =
  | { status: "none" }
  | { status: "connected"; session: OneDriveSession }
  | { status: "error"; message: string };

export class OneDriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OneDriveAuthError";
  }
}

function getLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function getSessionStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

/** Return the build-time environment Client ID, if configured. */
export function getEnvClientId(): string {
  return (process.env.NEXT_PUBLIC_ONEDRIVE_CLIENT_ID ?? "").trim();
}

export function sanitizeSyncFolderName(raw: string): string {
  const cleaned = raw
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    .join("/");
  return cleaned || DEFAULT_SYNC_FOLDER;
}

export function readOneDriveConfig(storage: StorageLike | null = getLocalStorage()): OneDriveConfig {
  const defaults: OneDriveConfig = {
    customClientId: "",
    syncFolder: DEFAULT_SYNC_FOLDER,
    lastSyncAt: null,
  };
  if (!storage) return defaults;
  try {
    const raw = storage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      customClientId: typeof parsed.customClientId === "string" ? parsed.customClientId.trim() : "",
      syncFolder:
        typeof parsed.syncFolder === "string" ? sanitizeSyncFolderName(parsed.syncFolder) : DEFAULT_SYNC_FOLDER,
      lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null,
      autoSync: typeof parsed.autoSync === "boolean" ? parsed.autoSync : undefined,
    };
  } catch {
    return defaults;
  }
}

export function writeOneDriveConfig(
  patch: Partial<OneDriveConfig>,
  storage: StorageLike | null = getLocalStorage(),
): OneDriveConfig {
  const current = readOneDriveConfig(storage);
  const next: OneDriveConfig = {
    customClientId:
      patch.customClientId !== undefined ? patch.customClientId.trim() : current.customClientId,
    syncFolder:
      patch.syncFolder !== undefined ? sanitizeSyncFolderName(patch.syncFolder) : current.syncFolder,
    lastSyncAt: patch.lastSyncAt !== undefined ? patch.lastSyncAt : current.lastSyncAt,
    autoSync: patch.autoSync !== undefined ? patch.autoSync : current.autoSync,
  };
  if (storage) {
    try {
      storage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota / private-mode errors.
    }
  }
  return next;
}

/** Resolve the active Client ID: env variable wins, then saved manual Client ID. */
export function resolveClientId(
  storage: StorageLike | null = getLocalStorage(),
  envClientId: string = getEnvClientId(),
): string {
  const env = envClientId.trim();
  if (env) return env;
  return readOneDriveConfig(storage).customClientId.trim();
}

export function readOneDriveSession(storage: StorageLike | null = getLocalStorage()): OneDriveSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.accessToken !== "string" ||
      !parsed.accessToken ||
      typeof parsed.expiresAt !== "number" ||
      typeof parsed.clientId !== "string" ||
      !parsed.clientId
    ) {
      return null;
    }
    const account =
      parsed.account &&
      typeof parsed.account === "object" &&
      typeof (parsed.account as Record<string, unknown>).displayName === "string"
        ? {
            displayName: String((parsed.account as Record<string, unknown>).displayName),
            email: String((parsed.account as Record<string, unknown>).email ?? ""),
          }
        : undefined;
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === "string" ? parsed.refreshToken : undefined,
      expiresAt: parsed.expiresAt,
      clientId: parsed.clientId,
      account,
    };
  } catch {
    return null;
  }
}

export function writeOneDriveSession(
  session: OneDriveSession,
  storage: StorageLike | null = getLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors.
  }
}

export function disconnectOneDrive(
  local: StorageLike | null = getLocalStorage(),
  session: StorageLike | null = getSessionStorage(),
): void {
  try {
    local?.removeItem(SESSION_STORAGE_KEY);
    local?.removeItem(PENDING_AUTH_KEY);
    session?.removeItem(PENDING_AUTH_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/** RFC 4648 base64url encoding without padding. */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === "function" ? btoa(binary) : Buffer.from(bytes).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** Generate a cryptographically random PKCE code_verifier (86 URL-safe chars). */
export function generateCodeVerifier(): string {
  const bytes = new Uint8Array(64);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/** Compute the S256 PKCE code_challenge for a verifier. */
export async function computeCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

/** Generate a random CSRF state token. */
export function generateState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/** Redirect URI used for Microsoft SPA OAuth callback: always the app origin root. */
export function getRedirectUri(): string {
  if (typeof window === "undefined") return "http://localhost:43210/";
  return `${window.location.origin}/`;
}

export function buildAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scopes?: readonly string[];
}): string {
  const url = new URL(MS_AUTHORIZE_URL);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", (params.scopes ?? ONEDRIVE_SCOPES).join(" "));
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", params.state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

function savePendingPkce(
  pending: PendingPkceAuth,
  session: StorageLike | null = getSessionStorage(),
  local: StorageLike | null = getLocalStorage(),
): void {
  const payload = JSON.stringify(pending);
  try {
    session?.setItem(PENDING_AUTH_KEY, payload);
  } catch {
    // Ignore.
  }
  try {
    local?.setItem(PENDING_AUTH_KEY, payload);
  } catch {
    // Ignore.
  }
}

function readPendingPkce(
  session: StorageLike | null = getSessionStorage(),
  local: StorageLike | null = getLocalStorage(),
): PendingPkceAuth | null {
  for (const store of [session, local]) {
    if (!store) continue;
    try {
      const raw = store.getItem(PENDING_AUTH_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (
        typeof parsed.verifier === "string" &&
        typeof parsed.state === "string" &&
        typeof parsed.clientId === "string" &&
        typeof parsed.redirectUri === "string"
      ) {
        return {
          verifier: parsed.verifier,
          state: parsed.state,
          clientId: parsed.clientId,
          redirectUri: parsed.redirectUri,
          createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
        };
      }
    } catch {
      // Ignore malformed entry.
    }
  }
  return null;
}

function clearPendingPkce(
  session: StorageLike | null = getSessionStorage(),
  local: StorageLike | null = getLocalStorage(),
): void {
  try {
    session?.removeItem(PENDING_AUTH_KEY);
    local?.removeItem(PENDING_AUTH_KEY);
  } catch {
    // Ignore.
  }
}

/**
 * Prepare a PKCE login request, store the verifier/state, and return the
 * Microsoft authorization URL to navigate to.
 */
export async function prepareOneDriveLogin(options: {
  clientId: string;
  redirectUri?: string;
  sessionStorage?: StorageLike | null;
  localStorage?: StorageLike | null;
}): Promise<string> {
  const clientId = options.clientId.trim();
  if (!clientId) {
    throw new OneDriveAuthError("Enter your Microsoft Azure App Client ID before connecting OneDrive.");
  }
  const redirectUri = options.redirectUri ?? getRedirectUri();
  const verifier = generateCodeVerifier();
  const codeChallenge = await computeCodeChallenge(verifier);
  const state = generateState();
  savePendingPkce(
    { verifier, state, clientId, redirectUri, createdAt: Date.now() },
    options.sessionStorage ?? getSessionStorage(),
    options.localStorage ?? getLocalStorage(),
  );
  return buildAuthorizeUrl({ clientId, redirectUri, codeChallenge, state });
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

async function requestToken(
  body: URLSearchParams,
  fetchFn: typeof fetch = fetch,
): Promise<TokenResponse> {
  const res = await fetchFn(MS_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  let json: TokenResponse = {};
  try {
    json = (await res.json()) as TokenResponse;
  } catch {
    // Fall through to status error.
  }
  if (!res.ok || !json.access_token) {
    const detail = json.error_description || json.error || `HTTP ${res.status}`;
    throw new OneDriveAuthError(`Could not complete OneDrive sign-in: ${detail}`);
  }
  return json;
}

/**
 * Inspect the current URL query string for an OAuth callback (?code=&state= or ?error=),
 * exchange the authorization code for tokens using PKCE, persist the session, and strip
 * OAuth parameters from the browser address bar.
 */
export async function consumeOAuthCallback(options?: {
  search?: string;
  fetchFn?: typeof fetch;
  sessionStorage?: StorageLike | null;
  localStorage?: StorageLike | null;
  cleanUrl?: boolean;
}): Promise<OAuthCallbackResult> {
  const search = options?.search ?? (typeof window !== "undefined" ? window.location.search : "");
  const params = new URLSearchParams(search);
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");
  const errorDescription = params.get("error_description");

  if (!code && !error) {
    return { status: "none" };
  }

  const sessStore = options?.sessionStorage ?? getSessionStorage();
  const locStore = options?.localStorage ?? getLocalStorage();

  const stripParams = () => {
    if (options?.cleanUrl === false || typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("code");
      url.searchParams.delete("state");
      url.searchParams.delete("session_state");
      url.searchParams.delete("error");
      url.searchParams.delete("error_description");
      window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    } catch {
      // Ignore history errors.
    }
  };

  if (error) {
    clearPendingPkce(sessStore, locStore);
    stripParams();
    return {
      status: "error",
      message: errorDescription || `OneDrive sign-in was cancelled (${error}).`,
    };
  }

  const pending = readPendingPkce(sessStore, locStore);
  clearPendingPkce(sessStore, locStore);
  stripParams();

  if (!pending) {
    return {
      status: "error",
      message: "OneDrive sign-in session expired. Please click Connect OneDrive again.",
    };
  }

  if (!state || state !== pending.state) {
    return {
      status: "error",
      message: "OneDrive sign-in state did not match. Please try connecting again.",
    };
  }

  try {
    const body = new URLSearchParams({
      client_id: pending.clientId,
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: pending.redirectUri,
      code_verifier: pending.verifier,
      scope: ONEDRIVE_SCOPES.join(" "),
    });
    const tokenData = await requestToken(body, options?.fetchFn ?? fetch);
    const expiresInSec = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 3600;
    const session: OneDriveSession = {
      accessToken: tokenData.access_token!,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + expiresInSec * 1000,
      clientId: pending.clientId,
    };
    writeOneDriveSession(session, locStore);
    return { status: "connected", session };
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not complete OneDrive sign-in.",
    };
  }
}

/**
 * Return a valid Microsoft Graph access token, refreshing silently via refresh_token
 * if the cached access token is close to expiry.
 */
export async function getValidAccessToken(options?: {
  fetchFn?: typeof fetch;
  localStorage?: StorageLike | null;
  now?: number;
}): Promise<string> {
  const locStore = options?.localStorage ?? getLocalStorage();
  const session = readOneDriveSession(locStore);
  if (!session) {
    throw new OneDriveAuthError("OneDrive is not connected.");
  }
  const now = options?.now ?? Date.now();
  if (session.expiresAt - now > TOKEN_EXPIRY_BUFFER_MS) {
    return session.accessToken;
  }
  if (!session.refreshToken) {
    throw new OneDriveAuthError("Your OneDrive session expired. Please reconnect OneDrive.");
  }
  const body = new URLSearchParams({
    client_id: session.clientId,
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
    scope: ONEDRIVE_SCOPES.join(" "),
  });
  const tokenData = await requestToken(body, options?.fetchFn ?? fetch);
  const expiresInSec = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 3600;
  const updated: OneDriveSession = {
    ...session,
    accessToken: tokenData.access_token!,
    refreshToken: tokenData.refresh_token ?? session.refreshToken,
    expiresAt: now + expiresInSec * 1000,
  };
  writeOneDriveSession(updated, locStore);
  return updated.accessToken;
}
