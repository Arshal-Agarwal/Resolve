import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AuthContext } from "@/lib/auth-context";
import type { AuthenticatedUser, AuthContextValue, AuthStatus } from "@/lib/auth-context";
import { isLocalDashboardPreview } from "@/features/platform-admin/localDemo";

// Keep the refresh cookie on the same site as the frontend. Localhost and
// 127.0.0.1 are different cookie sites, even though they reach the same
// machine; a fixed API host can therefore make login succeed and then lose the
// session on the full-page redirect.
const localAuthApiUrl =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? `${window.location.protocol}//${window.location.hostname}:4001`
    : undefined;
const AUTH_API_URL = (
  localAuthApiUrl || import.meta.env["VITE_AUTH_API_URL"] || "http://localhost:4001"
).replace(/\/$/, "");
const CLIENT_HEADER = { "X-Resolve-Client": "web" };

interface TokenPair {
  accessToken: string;
  expiresIn: number;
  user?: AuthenticatedUser;
}

interface ApiErrorBody {
  error?: { message?: string };
}

class AuthRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function authRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; accessToken?: string } = {},
): Promise<{ response: Response; body: T }> {
  const response = await fetch(`${AUTH_API_URL}/api/v1/auth${path}`, {
    method: options.method ?? "GET",
    credentials: "include",
    headers: {
      ...CLIENT_HEADER,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const body = response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  if (!response.ok) {
    const error = body as ApiErrorBody;
    throw new AuthRequestError(
      error.error?.message ?? "Authentication request failed.",
      response.status,
    );
  }
  return { response, body };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const refreshInFlight = useRef<Promise<void> | null>(null);

  const establishSession = useCallback(async (pair: TokenPair) => {
    const session = await authRequest<{ user: AuthenticatedUser }>("/session", {
      accessToken: pair.accessToken,
    });
    setAccessToken(pair.accessToken);
    setUser(session.body.user);
    setExpiresAt(Date.now() + pair.expiresIn * 1000);
    setMfaChallengeToken(null);
    setStatus("authenticated");
  }, []);

  const refreshSession = useCallback(() => {
    if (refreshInFlight.current) return refreshInFlight.current;
    refreshInFlight.current = (async () => {
      try {
        const { body } = await authRequest<TokenPair>("/refresh", {
          method: "POST",
          body: {},
        });
        await establishSession(body);
      } catch (error) {
        setAccessToken(null);
        setUser(null);
        setExpiresAt(null);
        setStatus(
          error instanceof AuthRequestError && [401, 403].includes(error.status)
            ? "unauthenticated"
            : "unavailable",
        );
      } finally {
        refreshInFlight.current = null;
      }
    })();
    return refreshInFlight.current;
  }, [establishSession]);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      isLocalDashboardPreview(
        window.location.pathname,
        window.location.hostname,
        import.meta.env.DEV,
      )
    ) {
      setStatus("unauthenticated");
      return;
    }
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    if (status !== "authenticated" || expiresAt === null) return;
    const timeout = window.setTimeout(
      () => void refreshSession(),
      Math.max(expiresAt - Date.now() - 30_000, 1_000),
    );
    return () => window.clearTimeout(timeout);
  }, [expiresAt, refreshSession, status]);

  const login = useCallback(
    async (email: string, password: string, organizationSlug: string) => {
      const { response, body } = await authRequest<
        TokenPair | { mfaRequired: true; mfaChallengeToken: string }
      >("/login", {
        method: "POST",
        body: { email, password, organizationSlug },
      });
      if (response.status === 202 && "mfaChallengeToken" in body) {
        setMfaChallengeToken(body.mfaChallengeToken);
        return true;
      }
      if (!("accessToken" in body)) throw new Error("Authentication response was incomplete.");
      await establishSession(body);
      return false;
    },
    [establishSession],
  );

  const switchOrganization = useCallback(
    async (organizationId: string) => {
      if (!accessToken) throw new Error("Your session has expired. Sign in again.");
      const { body } = await authRequest<TokenPair>("/organizations/switch", {
        method: "POST",
        body: { organizationId },
        accessToken,
      });
      await establishSession(body);
    },
    [accessToken, establishSession],
  );

  const verifyMfa = useCallback(
    async (code: string) => {
      if (!mfaChallengeToken) throw new Error("The MFA challenge has expired. Sign in again.");
      const { body } = await authRequest<TokenPair>("/mfa/verify", {
        method: "POST",
        body: { mfaChallengeToken, code },
      });
      await establishSession(body);
    },
    [establishSession, mfaChallengeToken],
  );

  const logout = useCallback(async () => {
    let token = accessToken;
    if (!token || expiresAt === null || expiresAt <= Date.now()) {
      const { body } = await authRequest<TokenPair>("/refresh", {
        method: "POST",
        body: {},
      });
      token = body.accessToken;
    }
    await authRequest<void>("/logout", {
      method: "POST",
      body: {},
      accessToken: token,
    });
    setAccessToken(null);
    setUser(null);
    setExpiresAt(null);
    setMfaChallengeToken(null);
    setStatus("unauthenticated");
  }, [accessToken, expiresAt]);

  const requestPasswordReset = useCallback(async (email: string, organizationSlug: string) => {
    await authRequest("/password-reset/request", {
      method: "POST",
      body: { email, organizationSlug },
    });
  }, []);

  const confirmPasswordReset = useCallback(async (resetToken: string, newPassword: string) => {
    await authRequest("/password-reset/confirm", {
      method: "POST",
      body: { resetToken, newPassword },
    });
  }, []);

  const acceptInvitation = useCallback(
    async (invitationToken: string, newPassword: string) => {
      const { body } = await authRequest<TokenPair>("/invitations/accept", {
        method: "POST",
        body: { invitationToken, newPassword },
      });
      await establishSession(body);
    },
    [establishSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      accessToken,
      mfaRequired: Boolean(mfaChallengeToken),
      login,
      switchOrganization,
      verifyMfa,
      logout,
      requestPasswordReset,
      confirmPasswordReset,
      acceptInvitation,
    }),
    [
      acceptInvitation,
      accessToken,
      confirmPasswordReset,
      login,
      logout,
      mfaChallengeToken,
      requestPasswordReset,
      status,
      switchOrganization,
      user,
      verifyMfa,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
