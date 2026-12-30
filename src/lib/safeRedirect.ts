/**
 * Validates a caller-supplied redirect target before we send a user to it.
 *
 * `next` / `redirect_to` reach us from three places — the sign-in form, the
 * emailed link that lands on `/auth/confirm`, and the OAuth round trip through
 * `/auth/callback` — so every one of them funnels through here.
 *
 * Supabase round-trips absolute URLs, which is why `origin` is accepted: a
 * same-origin absolute URL is reduced to its path rather than rejected.
 */
export function getSafeRedirectPath(
  value: string | null | undefined,
  fallback: string,
  origin?: string
): string {
  if (!value) return fallback;

  // A newline lets a crafted value smuggle a second header on some stacks.
  if (/[\n\r\t]/.test(value)) return fallback;

  if (value.startsWith("/")) {
    // `//evil.com` is protocol-relative, and browsers normalise the backslash
    // form `/\evil.com` into the same thing.
    if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
    return value;
  }

  if (origin) {
    try {
      const url = new URL(value);
      // Deliberately drops the hash — it is never needed and only widens what
      // an attacker can smuggle through.
      if (url.origin === origin && !url.pathname.startsWith("//")) return url.pathname + url.search;
    } catch {
      return fallback;
    }
  }

  return fallback;
}

// Supabase can echo the entire emailRedirectTo callback into the signed hook.
// Unwrap that one known callback, never an arbitrary URL or another auth loop.
export function getEmailDestination(value: string | null, origin: string): string {
  const fallback = "/app";
  const url = new URL(getSafeRedirectPath(value, fallback, origin), origin);
  if (url.origin !== origin) return fallback;
  const next = url.pathname.replace(/\/+$/, "") === "/auth/confirm"
    ? getSafeRedirectPath(url.searchParams.get("redirect_to") ?? url.searchParams.get("next"), fallback, origin)
    : url.pathname + url.search;
  const destination = new URL(next, origin);
  if (destination.origin !== origin || destination.pathname.startsWith("/auth/") ||
      destination.pathname.startsWith("//")) return fallback;
  return destination.pathname + destination.search;
}
