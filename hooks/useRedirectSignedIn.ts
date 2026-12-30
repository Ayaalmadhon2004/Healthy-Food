"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/context/LanguageContext";
import { useUserData } from "@/hooks/useUserData";
import { isProtected } from "@/lib/protectedRoutes";

// Leaves the sign-in pages for `next` (or home). `go` is also what a successful sign-in uses.
// A visitor who already has a working session is sent there without seeing the form again.
export function useRedirectSignedIn(next: string | null) {
  const router = useRouter();
  const { path } = useLanguage();
  const submittedRef = useRef(false);

  const go = useCallback(() => {
    const target = next ?? "/";
    // A full load for signed-in pages: the router may still remember the "please sign in" redirect.
    if (isProtected(target.split(/[?#]/)[0])) {
      window.location.assign(path(target));
      return;
    }
    router.replace(path(target));
    router.refresh();
  }, [next, path, router]);

  useEffect(() => {
    if (!document.cookie.split("; ").some((c) => c.startsWith("sb-") && c.includes("-auth-token"))) return;
    let cancelled = false;
    // Ask the server rather than trusting the stored user: an expired session must still show the form.
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || submittedRef.current || !data?.user) return;
        useUserData.getState().setUser(data.user);
        go();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [go]);

  return { go, submittedRef };
}
