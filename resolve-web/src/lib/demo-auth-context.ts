import { createContext, useContext } from "react";

export type AuthStatus = "checking" | "authenticated" | "unauthenticated";

export type DemoAuthValue = {
  status: AuthStatus;
  login: (username: string, password: string) => boolean;
  logout: () => void;
};

export const DemoAuthContext = createContext<DemoAuthValue | null>(null);

export function useDemoAuth() {
  const value = useContext(DemoAuthContext);
  if (!value) {
    throw new Error("useDemoAuth must be used within DemoAuthProvider.");
  }
  return value;
}

export function safeInternalRedirect(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/app";
  }

  const target = new URL(value, "https://resolve.demo");
  if (target.origin !== "https://resolve.demo" || target.pathname === "/login") {
    return "/app";
  }
  return `${target.pathname}${target.search}${target.hash}`;
}
