// Signing out must work on a bad connection. supabase-js keeps the session when the sign-out request
// fails, so in that case the session cookies are removed here: the next person on a shared phone must
// not find the account still open. No framework imports: unit-tested.

export interface CookieJar {
  read: () => string;
  expire: (name: string) => void;
}

// sb-<project>-auth-token, possibly chunked (.0, .1) or the PKCE "-code-verifier".
const AUTH_COOKIE = /^sb-.+-auth-token(-code-verifier)?(\.\d+)?$/;
const TIMEOUT_MS = 8000;

export function authCookieNames(cookieString: string): string[] {
  return cookieString
    .split(";")
    .map((part) => part.split("=")[0].trim())
    .filter((name) => AUTH_COOKIE.test(name));
}

export const documentCookies: CookieJar = {
  read: () => document.cookie,
  expire: (name) => {
    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
  },
};

// True only when no session is left on this device.
export async function signOutThisDevice(
  signOut: () => Promise<{ error: unknown }>,
  jar: CookieJar = documentCookies,
  timeoutMs: number = TIMEOUT_MS,
): Promise<boolean> {
  const expireAll = () => authCookieNames(jar.read()).forEach((name) => jar.expire(name));

  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = Promise.resolve().then(signOut);
  try {
    await Promise.race([
      attempt,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Sign-out timed out")), timeoutMs);
      }),
    ]);
  } catch (error) {
    console.error("Sign-out request failed:", error instanceof Error ? error.message : error);
    // A late answer may write the session back: remove it again when the request finally settles.
    attempt.then(expireAll, expireAll);
  } finally {
    clearTimeout(timer);
  }

  expireAll();
  return authCookieNames(jar.read()).length === 0;
}
