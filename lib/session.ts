/**
 * Session ID management for player identity.
 * Uses cookies to persist identity across page refreshes.
 */

const SESSION_COOKIE_NAME = "garmish-session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

/**
 * Get or create a session ID for this browser.
 * Session ID is stored in a cookie and persists across page refreshes.
 */
export function getOrCreateSessionId(): string {
  if (typeof window === "undefined") {
    return ""; // Return empty string on server - component will handle loading state
  }

  let sessionId = getCookie(SESSION_COOKIE_NAME);

  if (!sessionId) {
    sessionId = crypto.randomUUID();
    setCookie(SESSION_COOKIE_NAME, sessionId, SESSION_MAX_AGE);
  }

  return sessionId;
}

function getCookie(name: string): string | null {
  const cookies = document.cookie.split(";");
  for (const cookie of cookies) {
    const [key, value] = cookie.trim().split("=");
    if (key === name) {
      return decodeURIComponent(value);
    }
  }
  return null;
}

function setCookie(name: string, value: string, maxAge: number): void {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}
