import { describe, expect, it, vi } from "vitest";
import {
  MS_TOKEN_URL,
  NEEDS_SIGNIN_KEY,
  SIGN_IN_AGAIN_MESSAGE,
  SPA_REFRESH_TOKEN_LIFETIME_MS,
  buildAuthorizeUrl,
  clearStaleOneDriveAuth,
  computeCodeChallenge,
  consumeOAuthCallback,
  disconnectOneDrive,
  generateCodeVerifier,
  getOneDriveAuthStatus,
  getValidAccessToken,
  hasOAuthCallbackParams,
  isExpiredGrantError,
  prepareOneDriveLogin,
  readNeedsOneDriveSignIn,
  readOneDriveConfig,
  readOneDriveSession,
  resolveClientId,
  sanitizeSyncFolderName,
  shouldStartSilentOneDriveRenew,
  writeOneDriveConfig,
  writeOneDriveSession,
} from "./onedrive-auth";
import type { StorageLike } from "./onedrive-tombstones";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe("onedrive-auth", () => {
  it("generates RFC 7636 PKCE verifier and S256 challenge", async () => {
    const verifier = generateCodeVerifier();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/);

    const challenge1 = await computeCodeChallenge(verifier);
    const challenge2 = await computeCodeChallenge(verifier);
    expect(challenge1).toBe(challenge2);
    expect(challenge1).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge1).not.toBe(verifier);
  });

  it("resolves env Client ID first and falls back to saved manual Client ID", () => {
    const store = memoryStorage();
    expect(resolveClientId(store, "")).toBe("");
    writeOneDriveConfig({ customClientId: "manual-client-id" }, store);
    expect(resolveClientId(store, "")).toBe("manual-client-id");
    expect(resolveClientId(store, "env-client-id")).toBe("env-client-id");
  });

  it("sanitizes sync folder paths safely", () => {
    expect(sanitizeSyncFolderName("  /Sketchnotes/../Scans/  ")).toBe("Sketchnotes/Scans");
    expect(sanitizeSyncFolderName("///")).toBe("Sketchnote Library");
    expect(readOneDriveConfig(memoryStorage()).syncFolder).toBe("Sketchnote Library");
  });

  it("keeps v1 OneDrive config readable and treats missing autoSync as on", () => {
    const store = memoryStorage();
    store.setItem(
      "sketchnote-library.onedrive.config.v1",
      JSON.stringify({ customClientId: "abc", syncFolder: "Sketchnote Library", lastSyncAt: null }),
    );
    const loaded = readOneDriveConfig(store);
    expect(loaded.customClientId).toBe("abc");
    expect(loaded.autoSync).toBeUndefined();
    const saved = writeOneDriveConfig({ lastSyncAt: "2026-12-28T00:00:00.000Z" }, store);
    expect(saved.autoSync).toBeUndefined();
    expect(saved.lastSyncAt).toBe("2026-12-28T00:00:00.000Z");
    writeOneDriveConfig({ autoSync: false }, store);
    expect(readOneDriveConfig(store).autoSync).toBe(false);
    writeOneDriveConfig({ autoSync: true }, store);
    expect(readOneDriveConfig(store).autoSync).toBe(true);
  });

  it("builds a valid Microsoft PKCE authorize URL", () => {
    const url = new URL(
      buildAuthorizeUrl({
        clientId: "client-123",
        redirectUri: "https://sketchnotes.acrefind.com/",
        codeChallenge: "challenge-abc",
        state: "state-xyz",
      }),
    );
    expect(url.origin).toBe("https://login.microsoftonline.com");
    expect(url.searchParams.get("client_id")).toBe("client-123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://sketchnotes.acrefind.com/");
    expect(url.searchParams.get("code_challenge")).toBe("challenge-abc");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe("state-xyz");
    expect(url.searchParams.get("scope")).toContain("Files.ReadWrite");
  });

  it("completes PKCE callback exchange and rejects mismatched state", async () => {
    const sess = memoryStorage();
    const loc = memoryStorage();

    const authUrl = new URL(
      await prepareOneDriveLogin({
        clientId: "client-123",
        redirectUri: "https://sketchnotes.acrefind.com/",
        sessionStorage: sess,
        localStorage: loc,
      }),
    );
    const state = authUrl.searchParams.get("state")!;

    // Mismatched state is rejected cleanly.
    const bad = await consumeOAuthCallback({
      search: "?code=abc&state=wrong-state",
      sessionStorage: sess,
      localStorage: loc,
      cleanUrl: false,
    });
    expect(bad.status).toBe("error");

    // Re-prepare and complete valid exchange.
    const authUrl2 = new URL(
      await prepareOneDriveLogin({
        clientId: "client-123",
        redirectUri: "https://sketchnotes.acrefind.com/",
        sessionStorage: sess,
        localStorage: loc,
      }),
    );
    const state2 = authUrl2.searchParams.get("state")!;
    expect(state2).not.toBe(state);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(MS_TOKEN_URL);
      expect(init?.method).toBe("POST");
      const params = new URLSearchParams(String(init?.body));
      expect(params.get("grant_type")).toBe("authorization_code");
      expect(params.get("code")).toBe("auth-code-999");
      expect(params.get("code_verifier")).toBeTruthy();
      return new Response(
        JSON.stringify({ access_token: "tok-1", refresh_token: "ref-1", expires_in: 3600 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const ok = await consumeOAuthCallback({
      search: `?code=auth-code-999&state=${state2}`,
      fetchFn: fetchMock,
      sessionStorage: sess,
      localStorage: loc,
      cleanUrl: false,
    });
    expect(ok.status).toBe("connected");
    if (ok.status === "connected") {
      expect(ok.session.accessToken).toBe("tok-1");
      expect(ok.session.refreshToken).toBe("ref-1");
    }
    expect(readOneDriveSession(loc)?.accessToken).toBe("tok-1");
  });

  it("refreshes expiring tokens via refresh_token and clears session on disconnect", async () => {
    const loc = memoryStorage();
    const now = 1_700_000_000_000;
    writeOneDriveSession(
      {
        accessToken: "old-token",
        refreshToken: "ref-token",
        expiresAt: now + 10_000, // Within 60s buffer -> must refresh
        clientId: "client-123",
      },
      loc,
    );

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ access_token: "fresh-token", refresh_token: "ref-token-2", expires_in: 3600 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const token = await getValidAccessToken({ fetchFn: fetchMock, localStorage: loc, now });
    expect(token).toBe("fresh-token");
    expect(readOneDriveSession(loc)?.refreshToken).toBe("ref-token-2");

    disconnectOneDrive(loc, memoryStorage());
    expect(readOneDriveSession(loc)).toBeNull();
  });

  it("detects Microsoft expired-grant errors", () => {
    expect(
      isExpiredGrantError(
        "AADSTS70000: The user could not be authenticated as the grant is expired. The user must sign in again.",
      ),
    ).toBe(true);
    expect(isExpiredGrantError("AADSTS700084: The refresh token was issued to a single page app")).toBe(true);
    expect(isExpiredGrantError("invalid_grant")).toBe(true);
    expect(isExpiredGrantError("network down")).toBe(false);
  });

  it("clears an expired SPA grant and reports Sign in again instead of connected", async () => {
    const loc = memoryStorage();
    const sess = memoryStorage();
    const signedInAt = 1_700_000_000_000;
    writeOneDriveSession(
      {
        accessToken: "still-cached",
        refreshToken: "expired-refresh",
        expiresAt: signedInAt + SPA_REFRESH_TOKEN_LIFETIME_MS + 3_600_000,
        clientId: "client-123",
        signedInAt,
        refreshExpiresAt: signedInAt + SPA_REFRESH_TOKEN_LIFETIME_MS,
        account: { displayName: "Paul", email: "paul@example.com" },
      },
      loc,
    );

    const now = signedInAt + SPA_REFRESH_TOKEN_LIFETIME_MS + 1;
    expect(getOneDriveAuthStatus(loc, now)).toBe("needs-sign-in");

    const fetchMock = vi.fn() as unknown as typeof fetch;
    await expect(getValidAccessToken({ fetchFn: fetchMock, localStorage: loc, sessionStorage: sess, now })).rejects.toThrow(
      SIGN_IN_AGAIN_MESSAGE,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readOneDriveSession(loc)).toBeNull();
    expect(readNeedsOneDriveSignIn(loc)?.account?.email).toBe("paul@example.com");
    expect(getOneDriveAuthStatus(loc, now)).toBe("needs-sign-in");
  });

  it("clears a stale refresh token after Microsoft returns AADSTS70000", async () => {
    const loc = memoryStorage();
    const sess = memoryStorage();
    const now = 1_700_000_000_000;
    writeOneDriveSession(
      {
        accessToken: "old-token",
        refreshToken: "stale-refresh",
        expiresAt: now + 10_000,
        clientId: "client-123",
      },
      loc,
    );

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: "invalid_grant",
          error_description:
            "AADSTS70000: The user could not be authenticated as the grant is expired. The user must sign in again.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    await expect(getValidAccessToken({ fetchFn: fetchMock, localStorage: loc, sessionStorage: sess, now })).rejects.toThrow(
      SIGN_IN_AGAIN_MESSAGE,
    );
    expect(readOneDriveSession(loc)).toBeNull();
    expect(loc.getItem(NEEDS_SIGNIN_KEY)).toBeTruthy();
    expect(getOneDriveAuthStatus(loc, now)).toBe("needs-sign-in");
  });

  it("starts a fresh PKCE sign-in and never sends the expired refresh token", async () => {
    const loc = memoryStorage();
    const sess = memoryStorage();
    writeOneDriveConfig({ customClientId: "client-123" }, loc);
    writeOneDriveSession(
      {
        accessToken: "old-token",
        refreshToken: "expired-refresh",
        expiresAt: Date.now() - 1000,
        clientId: "client-123",
        signedInAt: Date.now() - SPA_REFRESH_TOKEN_LIFETIME_MS - 1000,
      },
      loc,
    );
    clearStaleOneDriveAuth(loc, sess);

    const url = new URL(
      await prepareOneDriveLogin({
        clientId: "client-123",
        redirectUri: "https://sketchnotes.acrefind.com/",
        sessionStorage: sess,
        localStorage: loc,
      }),
    );
    expect(url.searchParams.get("prompt")).toBe("select_account");
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(readOneDriveSession(loc)).toBeNull();
    expect(sess.getItem("sketchnote-library.onedrive.pkce.v1") ?? loc.getItem("sketchnote-library.onedrive.pkce.v1")).toContain(
      "verifier",
    );

    const pending = JSON.parse(loc.getItem("sketchnote-library.onedrive.pkce.v1") || "{}") as { state?: string };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const params = new URLSearchParams(String(init?.body));
      expect(params.get("grant_type")).toBe("authorization_code");
      expect(params.get("refresh_token")).toBeNull();
      expect(params.get("code_verifier")).toBeTruthy();
      return new Response(
        JSON.stringify({ access_token: "new-token", refresh_token: "new-refresh", expires_in: 3600 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const result = await consumeOAuthCallback({
      search: `?code=fresh-code&state=${pending.state}`,
      fetchFn: fetchMock,
      sessionStorage: sess,
      localStorage: loc,
      cleanUrl: false,
    });
    expect(result.status).toBe("connected");
    expect(readOneDriveSession(loc)?.accessToken).toBe("new-token");
    expect(readNeedsOneDriveSignIn(loc)).toBeNull();
    expect(getOneDriveAuthStatus(loc)).toBe("connected");
  });

  it("uses prompt=login after an expired grant fails during sign-in", async () => {
    const loc = memoryStorage();
    const sess = memoryStorage();
    writeOneDriveConfig({ customClientId: "client-123" }, loc);
    clearStaleOneDriveAuth(loc, sess, SIGN_IN_AGAIN_MESSAGE, { forceLoginPrompt: true });
    const url = new URL(
      await prepareOneDriveLogin({
        clientId: "client-123",
        redirectUri: "https://sketchnotes.acrefind.com/",
        sessionStorage: sess,
        localStorage: loc,
      }),
    );
    expect(url.searchParams.get("prompt")).toBe("login");
  });

  it("builds a silent top-level renew URL and asks for sign-in if Microsoft needs interaction", async () => {
    const loc = memoryStorage();
    const sess = memoryStorage();
    const signedInAt = Date.now() - SPA_REFRESH_TOKEN_LIFETIME_MS - 1000;
    writeOneDriveSession(
      {
        accessToken: "tok",
        refreshToken: "ref",
        expiresAt: Date.now() + 60_000,
        clientId: "client-123",
        signedInAt,
        account: { displayName: "Paul", email: "paul@example.com" },
      },
      loc,
    );
    expect(shouldStartSilentOneDriveRenew({ localStorage: loc, online: true, search: "" })).toBe(true);
    expect(hasOAuthCallbackParams("?code=abc&state=xyz")).toBe(true);
    expect(shouldStartSilentOneDriveRenew({ localStorage: loc, online: true, search: "?code=abc" })).toBe(false);

    const url = new URL(
      await prepareOneDriveLogin({
        clientId: "client-123",
        redirectUri: "https://sketchnotes.acrefind.com/",
        sessionStorage: sess,
        localStorage: loc,
        prompt: "none",
        silent: true,
      }),
    );
    expect(url.searchParams.get("prompt")).toBe("none");
    expect(url.searchParams.get("login_hint")).toBe("paul@example.com");

    const pending = JSON.parse(loc.getItem("sketchnote-library.onedrive.pkce.v1") || "{}") as { state?: string };
    const result = await consumeOAuthCallback({
      search: `?error=login_required&error_description=interaction_required&state=${pending.state}`,
      sessionStorage: sess,
      localStorage: loc,
      cleanUrl: false,
    });
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.message).toBe(SIGN_IN_AGAIN_MESSAGE);
      expect(result.needsSignIn).toBe(true);
    }
    expect(getOneDriveAuthStatus(loc)).toBe("needs-sign-in");
    expect(shouldStartSilentOneDriveRenew({ localStorage: loc, online: true, search: "" })).toBe(false);
  });
});
