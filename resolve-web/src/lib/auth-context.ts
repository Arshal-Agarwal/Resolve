import { createContext, useContext } from "react";

export type AuthStatus = "checking" | "authenticated" | "unauthenticated" | "unavailable";

export interface AuthenticatedUser {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  permissions: string[];
}

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthenticatedUser | null;
  accessToken: string | null;
  mfaRequired: boolean;
  login: (email: string, password: string, organizationSlug: string) => Promise<boolean>;
  switchOrganization: (organizationId: string) => Promise<void>;
  verifyMfa: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  requestPasswordReset: (email: string, organizationSlug: string) => Promise<void>;
  confirmPasswordReset: (resetToken: string, newPassword: string) => Promise<void>;
  acceptInvitation: (invitationToken: string, newPassword: string) => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider.");
  return value;
}

export function safeInternalRedirect(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/app";
  }

  const target = new URL(value, "https://resolve.local");
  if (target.origin !== "https://resolve.local" || target.pathname === "/login") {
    return "/app";
  }
  return `${target.pathname}${target.search}${target.hash}`;
}
