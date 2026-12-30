// Where to send someone after signing in (?next=). Only paths inside this site are accepted,
// so a crafted link cannot send a visitor to another website. No framework imports: unit-tested.
import { stripLocale } from "@/lib/i18n-routing";

const BASE = "http://internal.invalid";
const MAX_LENGTH = 1000;

// The locale-less path ("/tracker?meal=x") or null when the value is missing or not safe.
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || value.length > MAX_LENGTH || !value.startsWith("/")) return null;
  // Browsers read "\" as "/" and drop tabs/newlines, which would turn "/\evil.com" into another host.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;

  const path = stripLocale(url.pathname + url.search + url.hash);
  if (path.startsWith("//")) return null;
  const pathname = path.split(/[?#]/)[0];
  if (pathname === "/login" || pathname === "/signup" || pathname.startsWith("/api/")) return null;
  return path;
}

// "/login" + "/tracker" -> "/login?next=%2Ftracker". The home page needs no parameter.
export function withNext(href: string, next: string | null | undefined): string {
  const safe = safeNextPath(next);
  if (!safe || safe === "/") return href;
  return `${href}${href.includes("?") ? "&" : "?"}next=${encodeURIComponent(safe)}`;
}

export type LoginReason = "tracker" | "dashboard" | "booking" | "report" | "support" | "favorites";

// Order matters: the longer prefix first.
const REASONS: [string, LoginReason][] = [
  ["/tracker", "tracker"],
  ["/doctors/book", "booking"],
  ["/dashboard", "dashboard"],
  ["/report-area", "report"],
  ["/support", "support"],
  ["/favorites", "favorites"],
];

// Why the visitor is being asked to sign in, judged by where they were going.
export function loginReason(next: string | null): LoginReason | null {
  if (!next) return null;
  const pathname = next.split(/[?#]/)[0];
  return REASONS.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`))?.[1] ?? null;
}
