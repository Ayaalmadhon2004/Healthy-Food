// Browser-only helpers for a session that ended while a page was open.
import { localePath } from "@/lib/i18n-routing";
import { withNext } from "@/lib/nextPath";
import type { Lang } from "@/lib/types";

// True only when the server says nobody is signed in; false when it cannot be asked (offline).
export async function isSignedOut(): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    return res.ok && !(await res.json())?.user;
  } catch {
    return false;
  }
}

export function loginHref(lang: Lang): string {
  return withNext(localePath(lang, "/login"), window.location.pathname);
}

// For a failed action: sends a signed-out visitor to the sign-in page. Returns whether it did.
export async function redirectIfSignedOut(lang: Lang): Promise<boolean> {
  if (!(await isSignedOut())) return false;
  window.location.assign(loginHref(lang));
  return true;
}
