import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { DEMO_CREDENTIALS, DEMO_SESSION_KEY } from "@/lib/demo-auth-config";
import { DemoAuthContext } from "@/lib/demo-auth-context";
import type { AuthStatus, DemoAuthValue } from "@/lib/demo-auth-context";
import { DEMO_CURRENT_USER_KEY } from "@/auth/context/AuthContext";

export function DemoAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("checking");

  useEffect(() => {
    const syncSession = () => {
      setStatus(
        window.sessionStorage.getItem(DEMO_SESSION_KEY) === "true"
          ? "authenticated"
          : "unauthenticated",
      );
    };
    syncSession();
    window.addEventListener("focus", syncSession);
    window.addEventListener("pageshow", syncSession);
    return () => {
      window.removeEventListener("focus", syncSession);
      window.removeEventListener("pageshow", syncSession);
    };
  }, []);

  const value = useMemo<DemoAuthValue>(
    () => ({
      status,
      login: (username, password) => {
        const valid =
          username.trim().toLowerCase() === DEMO_CREDENTIALS.username &&
          password === DEMO_CREDENTIALS.password;
        if (valid) {
          window.sessionStorage.setItem(DEMO_SESSION_KEY, "true");
          window.sessionStorage.setItem(DEMO_CURRENT_USER_KEY, "u-ananya");
          setStatus("authenticated");
        }
        return valid;
      },
      logout: () => {
        window.sessionStorage.removeItem(DEMO_SESSION_KEY);
        setStatus("unauthenticated");
      },
    }),
    [status],
  );

  return <DemoAuthContext.Provider value={value}>{children}</DemoAuthContext.Provider>;
}
