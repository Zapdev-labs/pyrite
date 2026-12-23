"use client";

import { useEffect } from "react";

function activeSessionUpdatedAtMs(): number | null {
  const scope: unknown = window;
  if (!scope || typeof scope !== "object" || !("Clerk" in scope)) return null;
  const clerk = scope.Clerk;
  if (!clerk || typeof clerk !== "object") return null;
  if (!("session" in clerk) || !clerk.session || typeof clerk.session !== "object") return null;
  if (!("status" in clerk.session) || clerk.session.status !== "active") return null;

  let updatedAtMs = Date.now();
  if (
    "client" in clerk &&
    clerk.client &&
    typeof clerk.client === "object" &&
    "updatedAt" in clerk.client
  ) {
    const rawUpdatedAt = clerk.client.updatedAt;
    if (rawUpdatedAt instanceof Date) {
      updatedAtMs = rawUpdatedAt.getTime();
    } else if (typeof rawUpdatedAt === "string" || typeof rawUpdatedAt === "number") {
      updatedAtMs = new Date(rawUpdatedAt).getTime();
    }
  }
  return Number.isFinite(updatedAtMs) ? updatedAtMs : Date.now();
}

/**
 * Development instances of Clerk set the __session cookie from FAPI but can
 * omit the matching __client_uat cookie, which makes clerkMiddleware treat a
 * signed-in browser as signed out (session-token-but-no-client-uat).
 * Restore the client UAT hint when it is missing so middleware can validate
 * the session. Production instances set it server-side, so this is a no-op.
 */
export function ClerkCookieSync() {
  useEffect(() => {
    let finished = false;

    function sync() {
      if (finished) return;
      const updatedAtMs = activeSessionUpdatedAtMs();
      if (updatedAtMs === null) return;

      const cookies = document.cookie.split(";").map((part) => part.trim());
      const hasUat = cookies.some((part) => part.startsWith("__client_uat="));
      if (!hasUat) {
        const value = String(Math.floor(updatedAtMs / 1000));
        const sessionSuffix = cookies
          .map((part) => part.split("=")[0])
          .find((name) => name.startsWith("__session_"))
          ?.slice("__session_".length);
        const attributes = `Max-Age=31536000; Path=/; SameSite=Lax${
          window.location.protocol === "https:" ? "; Secure" : ""
        }`;
        document.cookie = `__client_uat=${value}; ${attributes}`;
        if (sessionSuffix) {
          document.cookie = `__client_uat_${sessionSuffix}=${value}; ${attributes}`;
        }
      }

      if (window.location.pathname.startsWith("/sign-in") || window.location.pathname.startsWith("/sign-up")) {
        finished = true;
        window.location.assign(new URL("/app", window.location.origin).toString());
      }
    }

    sync();
    const timer = window.setInterval(sync, 250);
    return () => window.clearInterval(timer);
  }, []);

  return null;
}
