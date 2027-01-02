/**
 * Client-side Microsoft OneDrive OAuth 2.0 PKCE authentication.
 *
 * Uses pure Web Crypto PKCE with redirect flow (no popups, no client secrets,
 * no backend server) so it works reliably on desktop browsers and installed
 * iOS/Android PWAs. Tokens live only in localStorage and are never logged or
 * included in JSON library backups.
 *
 * Microsoft issues SPA refresh tokens with a fixed 24-hour lifetime. Refreshing
 * an access token does not extend that window. When the grant expires, this
 * module clears the stale tokens and asks for a fresh authorization-code sign-in.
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
export const NEEDS_SIGNIN_KEY = "sketchnote-library.onedrive.needs-signin.v1";
export const SILENT_RENEW_KEY = "sketchnote-library.onedrive.silent-renew.v1";

/** Refresh tokens when less than 60 seconds remain before expiry. */
const TOKEN_EXPIRY_BUFFER_MS = 60_000;

/**
 * Microsoft SPA refresh tokens last 24 hours from the original sign-in.
 * Later refresh tokens keep that same expiry; the window does not slide.
 */
export const SPA_REFRESH_TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Start a top-level silent renew this long before the SPA grant expires. */
export const SILENT_RENEW_LEAD_MS = 5 * 60 * 1000;

export const SIGN_IN_AGAIN_MESSAGE = "Your OneDrive sign-in expired. Tap Sign in again.";

export type OneDriveAuthPrompt = "select_account" | "login" | "none";
export type OneDriveAuthStatus = "disconnected" | "connected" | "needs-sign-in";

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
  /** Epoch ms of the interactive or silent authorization-code sign-in that created this grant. */
  signedInAt?: number;
  /** Epoch ms when the SPA refresh token / grant expires, if known. */
  refreshExpiresAt?: number;
}

export interface OneDriveNeedsSignIn {
  clientId: string;
  account?: OneDriveAccount;
  reason: string;
  /** Next interactive sign-in should use prompt=login so Microsoft cannot reuse a stale grant. */
  forceLoginPrompt?: boolean;
}

export interface PendingPkceAuth {
  verifier: string;
  state: string;
  clientId: string;
  redirectUri: string;
  createdAt: number;
  prompt: OneDriveAuthPrompt;
  silent: boolean;
}

export type OAuthCallbackResult =
  | { status: "none" }
  | { status: "connected"; session: OneDriveSession }
  | { status: "error"; message: string; needsSignIn?: boolean };

export class OneDriveAuthError extends Error {
  readonly expiredGrant: boolean;

  constructor(message: string, expiredGrant = false) {
    super(message);
    this.name = "OneDriveAuthError";
    this.expiredGrant = expiredGrant;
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

function parseAccount(value: unknown): OneDriveAccount | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.displayName !== "string") return undefined;
  return {
    displayName: record.displayName,
    email: typeof record.email === "string" ? record.email : "",
  };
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
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === "string" ? parsed.refreshToken : undefined,
      expiresAt: parsed.expiresAt,
      clientId: parsed.clientId,
      account: parseAccount(parsed.account),
      signedInAt: typeof parsed.signedInAt === "number" ? parsed.signedInAt : undefined,
      refreshExpiresAt: typeof parsed.refreshExpiresAt === "number" ? parsed.refreshExpiresAt : undefined,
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

export function readNeedsOneDriveSignIn(
  storage: StorageLike | null = getLocalStorage(),
): OneDriveNeedsSignIn | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(NEEDS_SIGNIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.clientId !== "string" || !parsed.clientId) return null;
    return {
      clientId: parsed.clientId,
      account: parseAccount(parsed.account),
      reason: typeof parsed.reason === "string" ? parsed.reason : SIGN_IN_AGAIN_MESSAGE,
      forceLoginPrompt: parsed.forceLoginPrompt === true,
    };
  } catch {
    return null;
  }
}

export function writeNeedsOneDriveSignIn(
  record: OneDriveNeedsSignIn,
  storage: StorageLike | null = getLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(NEEDS_SIGNIN_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage errors.
  }
}

export function clearNeedsOneDriveSignIn(storage: StorageLike | null = getLocalStorage()): void {
  try {
    storage?.removeItem(NEEDS_SIGNIN_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function readSilentRenewAttempt(storage: StorageLike | null): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SILENT_RENEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return typeof parsed.attemptedAt === "number" ? parsed.attemptedAt : null;
  } catch {
    return null;
  }
}

export function markSilentOneDriveRenewAttempted(
  storage: StorageLike | null = getLocalStorage(),
  now: number = Date.now(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SILENT_RENEW_KEY, JSON.stringify({ attemptedAt: now }));
  } catch {
    // Ignore storage errors.
  }
}

export function clearSilentOneDriveRenewAttempt(storage: StorageLike | null = getLocalStorage()): void {
  try {
    storage?.removeItem(SILENT_RENEW_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function grantExpiresAt(session: OneDriveSession): number | null {
  if (typeof session.refreshExpiresAt === "number") return session.refreshExpiresAt;
  if (typeof session.signedInAt === "number") return session.signedInAt + SPA_REFRESH_TOKEN_LIFETIME_MS;
  return null;
}

export function isOneDriveGrantExpired(session: OneDriveSession, now: number = Date.now()): boolean {
  const expiresAt = grantExpiresAt(session);
  return expiresAt !== null && now >= expiresAt;
}

export function isExpiredGrantError(detail: string): boolean {
  const text = detail.toLowerCase();
  return (
    text.includes("aadsts70000") ||
    text.includes("aadsts70008") ||
    text.includes("aadsts700082") ||
    text.includes("aadsts700084") ||
    text.includes("invalid_grant") ||
    text.includes("grant is expired") ||
    text.includes("grant has expired") ||
    text.includes("refresh token has expired") ||
    text.includes("token has expired")
  );
}

export function isInteractionRequiredError(error: string, description = ""): boolean {
  const text = `${error} ${description}`.toLowerCase();
  return (
    text.includes("login_required") ||
    text.includes("interaction_required") ||
    text.includes("consent_required") ||
    text.includes("account_selection_required")
  );
}

export function hasOAuthCallbackParams(search?: string): boolean {
  const query = search ?? (typeof window !== "undefined" ? window.location.search : "");
  const params = new URLSearchParams(query.startsWith("?") || query.length === 0 ? query : `?${query}`);
  return Boolean(params.get("code") || params.get("error"));
}

export function getOneDriveAuthStatus(
  local: StorageLike | null = getLocalStorage(),
  now: number = Date.now(),
): OneDriveAuthStatus {
  if (readNeedsOneDriveSignIn(local)) return "needs-sign-in";
  const session = readOneDriveSession(local);
  if (!session) return "disconnected";
  if (isOneDriveGrantExpired(session, now)) return "needs-sign-in";
  if (session.expiresAt <= now && !session.refreshToken) return "needs-sign-in";
  return "connected";
}

/**
 * Drop expired tokens and the PKCE cache, but keep the Client ID, folder, and
 * account name so the user can sign in again with one tap.
 */
export function clearStaleOneDriveAuth(
  local: StorageLike | null = getLocalStorage(),
  sessionStore: StorageLike | null = getSessionStorage(),
  reason: string = SIGN_IN_AGAIN_MESSAGE,
  extras?: { forceLoginPrompt?: boolean },
): OneDriveNeedsSignIn | null {
  const session = readOneDriveSession(local);
  const existing = readNeedsOneDriveSignIn(local);
  const clientId = session?.clientId || existing?.clientId || resolveClientId(local);
  try {
    local?.removeItem(SESSION_STORAGE_KEY);
    local?.removeItem(PENDING_AUTH_KEY);
    sessionStore?.removeItem(PENDING_AUTH_KEY);
  } catch {
    // Ignore storage errors.
  }
  if (!clientId) {
    clearNeedsOneDriveSignIn(local);
    return null;
  }
  const record: OneDriveNeedsSignIn = {
    clientId,
    account: session?.account ?? existing?.account,
    reason,
    forceLoginPrompt: extras?.forceLoginPrompt ?? existing?.forceLoginPrompt,
  };
  writeNeedsOneDriveSignIn(record, local);
  return record;
}

export function disconnectOneDrive(
  local: StorageLike | null = getLocalStorage(),
  session: StorageLike | null = getSessionStorage(),
): void {
  try {
    local?.removeItem(SESSION_STORAGE_KEY);
    local?.removeItem(PENDING_AUTH_KEY);
    local?.removeItem(NEEDS_SIGNIN_KEY);
    local?.removeItem(SILENT_RENEW_KEY);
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
  prompt?: OneDriveAuthPrompt;
  loginHint?: string;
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
  url.searchParams.set("prompt", params.prompt ?? "select_account");
  const loginHint = params.loginHint?.trim();
  if (loginHint) url.searchParams.set("login_hint", loginHint);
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
        const prompt =
          parsed.prompt === "login" || parsed.prompt === "none" || parsed.prompt === "select_account"
            ? parsed.prompt
            : "select_account";
        return {
          verifier: parsed.verifier,
          state: parsed.state,
          clientId: parsed.clientId,
          redirectUri: parsed.redirectUri,
          createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
          prompt,
          silent: parsed.silent === true || prompt === "none",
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

export function interactiveSignInPrompt(
  local: StorageLike | null = getLocalStorage(),
): Exclude<OneDriveAuthPrompt, "none"> {
  return readNeedsOneDriveSignIn(local)?.forceLoginPrompt ? "login" : "select_account";
}

/**
 * Prepare a PKCE login request, store the verifier/state, and return the
 * Microsoft authorization URL to navigate to.
 *
 * Always starts a fresh PKCE pair. Never sends a stored refresh token.
 * Interactive sign-in clears any expired grant first so a stale token cannot
 * be reused.
 */
export async function prepareOneDriveLogin(options: {
  clientId: string;
  redirectUri?: string;
  sessionStorage?: StorageLike | null;
  localStorage?: StorageLike | null;
  prompt?: OneDriveAuthPrompt;
  loginHint?: string;
  silent?: boolean;
}): Promise<string> {
  const clientId = options.clientId.trim();
  if (!clientId) {
    throw new OneDriveAuthError("Enter your Microsoft Azure App Client ID before connecting OneDrive.");
  }
  const locStore = options.localStorage ?? getLocalStorage();
  const sessStore = options.sessionStorage ?? getSessionStorage();
  const silent = Boolean(options.silent) || options.prompt === "none";
  const prompt: OneDriveAuthPrompt = silent ? "none" : (options.prompt ?? interactiveSignInPrompt(locStore));

  if (!silent) {
    // A new interactive sign-in must never reuse a stored refresh token or PKCE cache.
    if (readOneDriveSession(locStore) || readNeedsOneDriveSignIn(locStore)) {
      clearStaleOneDriveAuth(locStore, sessStore);
    } else {
      clearPendingPkce(sessStore, locStore);
    }
  }

  const redirectUri = options.redirectUri ?? getRedirectUri();
  const verifier = generateCodeVerifier();
  const codeChallenge = await computeCodeChallenge(verifier);
  const state = generateState();
  clearPendingPkce(sessStore, locStore);
  savePendingPkce(
    { verifier, state, clientId, redirectUri, createdAt: Date.now(), prompt, silent },
    sessStore,
    locStore,
  );
  const loginHint =
    options.loginHint?.trim() ||
    readOneDriveSession(locStore)?.account?.email ||
    readNeedsOneDriveSignIn(locStore)?.account?.email ||
    "";
  return buildAuthorizeUrl({ clientId, redirectUri, codeChallenge, state, prompt, loginHint });
}

export function shouldStartSilentOneDriveRenew(options?: {
  localStorage?: StorageLike | null;
  now?: number;
  search?: string;
  online?: boolean;
}): boolean {
  const locStore = options?.localStorage ?? getLocalStorage();
  const now = options?.now ?? Date.now();
  if (options?.online === false) return false;
  if (hasOAuthCallbackParams(options?.search)) return false;
  if (readSilentRenewAttempt(locStore) !== null) return false;

  const needs = readNeedsOneDriveSignIn(locStore);
  if (needs) return true;

  const session = readOneDriveSession(locStore);
  if (!session) return false;
  const expiresAt = grantExpiresAt(session);
  if (expiresAt === null) return false;
  return now >= expiresAt - SILENT_RENEW_LEAD_MS;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
}

async function requestToken(
  body: URLSearchParams,
  fetchFn: typeof fetch = fetch,
  kind: "sign-in" | "renew" = "sign-in",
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
    const expired = isExpiredGrantError(`${json.error ?? ""} ${detail}`);
    const prefix = kind === "renew" ? "Could not renew OneDrive sign-in" : "Could not complete OneDrive sign-in";
    throw new OneDriveAuthError(`${prefix}: ${detail}`, expired);
  }
  return json;
}

function sessionFromTokenResponse(
  tokenData: TokenResponse,
  clientId: string,
  previous: OneDriveSession | null,
  now: number,
  signedInAt: number,
): OneDriveSession {
  const expiresInSec = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 3600;
  const refreshExpiresAt =
    typeof tokenData.refresh_token_expires_in === "number"
      ? now + tokenData.refresh_token_expires_in * 1000
      : signedInAt + SPA_REFRESH_TOKEN_LIFETIME_MS;
  return {
    accessToken: tokenData.access_token!,
    refreshToken: tokenData.refresh_token ?? previous?.refreshToken,
    expiresAt: now + expiresInSec * 1000,
    clientId,
    account: previous?.account,
    signedInAt,
    refreshExpiresAt,
  };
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

  const pending = readPendingPkce(sessStore, locStore);

  if (error) {
    clearPendingPkce(sessStore, locStore);
    stripParams();
    if (pending?.silent || isInteractionRequiredError(error, errorDescription ?? "")) {
      markSilentOneDriveRenewAttempted(locStore);
      clearStaleOneDriveAuth(locStore, sessStore, SIGN_IN_AGAIN_MESSAGE);
      return { status: "error", message: SIGN_IN_AGAIN_MESSAGE, needsSignIn: true };
    }
    if (isExpiredGrantError(`${error} ${errorDescription ?? ""}`)) {
      clearStaleOneDriveAuth(locStore, sessStore, SIGN_IN_AGAIN_MESSAGE, { forceLoginPrompt: true });
      return { status: "error", message: SIGN_IN_AGAIN_MESSAGE, needsSignIn: true };
    }
    return {
      status: "error",
      message: errorDescription || `OneDrive sign-in was cancelled (${error}).`,
    };
  }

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
    const tokenData = await requestToken(body, options?.fetchFn ?? fetch, "sign-in");
    const now = Date.now();
    const previous = readOneDriveSession(locStore);
    const session = sessionFromTokenResponse(tokenData, pending.clientId, previous, now, now);
    writeOneDriveSession(session, locStore);
    clearNeedsOneDriveSignIn(locStore);
    clearSilentOneDriveRenewAttempt(locStore);
    return { status: "connected", session };
  } catch (err) {
    const expired = err instanceof OneDriveAuthError && err.expiredGrant;
    if (expired) {
      clearStaleOneDriveAuth(locStore, sessStore, SIGN_IN_AGAIN_MESSAGE, { forceLoginPrompt: true });
      return { status: "error", message: SIGN_IN_AGAIN_MESSAGE, needsSignIn: true };
    }
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not complete OneDrive sign-in.",
    };
  }
}

function sessionStillMatches(storage: StorageLike | null, refreshToken: string | undefined, accessToken: string): boolean {
  const latest = readOneDriveSession(storage);
  if (!latest) return false;
  if (refreshToken) return latest.refreshToken === refreshToken;
  return latest.accessToken === accessToken;
}

/**
 * Return a valid Microsoft Graph access token, refreshing silently via refresh_token
 * if the cached access token is close to expiry.
 *
 * An expired SPA grant is cleared immediately. The stale refresh token is never
 * sent again after Microsoft reports that the grant has expired.
 */
export async function getValidAccessToken(options?: {
  fetchFn?: typeof fetch;
  localStorage?: StorageLike | null;
  sessionStorage?: StorageLike | null;
  now?: number;
}): Promise<string> {
  const locStore = options?.localStorage ?? getLocalStorage();
  const sessStore = options?.sessionStorage ?? getSessionStorage();
  const now = options?.now ?? Date.now();

  if (readNeedsOneDriveSignIn(locStore) && !readOneDriveSession(locStore)) {
    throw new OneDriveAuthError(SIGN_IN_AGAIN_MESSAGE, true);
  }

  const session = readOneDriveSession(locStore);
  if (!session) {
    throw new OneDriveAuthError("OneDrive is not connected.");
  }

  if (isOneDriveGrantExpired(session, now)) {
    clearStaleOneDriveAuth(locStore, sessStore);
    throw new OneDriveAuthError(SIGN_IN_AGAIN_MESSAGE, true);
  }

  if (session.expiresAt - now > TOKEN_EXPIRY_BUFFER_MS) {
    return session.accessToken;
  }
  if (!session.refreshToken) {
    clearStaleOneDriveAuth(locStore, sessStore);
    throw new OneDriveAuthError(SIGN_IN_AGAIN_MESSAGE, true);
  }

  const body = new URLSearchParams({
    client_id: session.clientId,
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
    scope: ONEDRIVE_SCOPES.join(" "),
  });
  try {
    const tokenData = await requestToken(body, options?.fetchFn ?? fetch, "renew");
    if (!sessionStillMatches(locStore, session.refreshToken, session.accessToken)) {
      const latest = readOneDriveSession(locStore);
      if (latest) return latest.accessToken;
      throw new OneDriveAuthError(SIGN_IN_AGAIN_MESSAGE, true);
    }
    const signedInAt = session.signedInAt ?? now;
    const updated = sessionFromTokenResponse(tokenData, session.clientId, session, now, signedInAt);
    if (session.signedInAt === undefined) {
      // Older sessions did not record the original sign-in time. Do not invent a new
      // 24-hour window from this refresh; wait for Microsoft to reject an expired grant.
      delete updated.signedInAt;
      if (typeof tokenData.refresh_token_expires_in !== "number") {
        delete updated.refreshExpiresAt;
      }
    } else if (typeof tokenData.refresh_token_expires_in !== "number") {
      // Keep the original grant window. Refreshing does not start a new 24-hour SPA lifetime.
      updated.refreshExpiresAt = grantExpiresAt(session) ?? updated.refreshExpiresAt;
    }
    writeOneDriveSession(updated, locStore);
    return updated.accessToken;
  } catch (err) {
    const expired =
      (err instanceof OneDriveAuthError && err.expiredGrant) ||
      (err instanceof Error && isExpiredGrantError(err.message));
    if (expired) {
      if (sessionStillMatches(locStore, session.refreshToken, session.accessToken)) {
        clearStaleOneDriveAuth(locStore, sessStore);
      }
      throw new OneDriveAuthError(SIGN_IN_AGAIN_MESSAGE, true);
    }
    throw err;
  }
}
