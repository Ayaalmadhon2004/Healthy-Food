// Signed-in pages, without the locale prefix. The proxy guards them and the service worker never stores them.
export const PROTECTED_ROUTES = [
  '/dashboard',
  '/doctors/book',
  '/tracker',
  '/report-area',
  '/support',
]

export function isProtected(pathWithoutLocale: string): boolean {
  return PROTECTED_ROUTES.some((p) => pathWithoutLocale === p || pathWithoutLocale.startsWith(`${p}/`))
}
