import type { TurnState } from "./engine";

/**
 * ============================================================================
 * TEMPORARY PERSISTENCE LAYER
 * ============================================================================
 *
 * Simple localStorage persistence for development.
 * Stores only the current TurnState to survive page refreshes.
 *
 * This will be replaced with Convex for:
 * - Real-time multi-player sync
 * - Server-authoritative game state
 * - Proper history/replay features
 *
 * Keep this simple - no complex abstractions that will be thrown away.
 * ============================================================================
 */

const STORAGE_KEY = "garmish-current-game";

/**
 * Save current turn state to localStorage
 */
export function saveTurnState(turnState: TurnState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(turnState));
    // Trigger custom event to notify same-tab listeners
    window.dispatchEvent(new Event("garmish-state-change"));
  } catch (error) {
    // Silently fail if localStorage unavailable (SSR, private browsing, etc)
    console.warn("Failed to save game state:", error);
  }
}

/**
 * Load saved turn state from localStorage
 */
export function loadTurnState(): TurnState | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    console.warn("Failed to load game state:", error);
    return null;
  }
}

/**
 * Clear saved turn state
 */
export function clearTurnState(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    // Trigger storage event listeners
    window.dispatchEvent(new Event("storage"));
  } catch (error) {
    console.warn("Failed to clear game state:", error);
  }
}

/**
 * Subscribe to turn state changes for useSyncExternalStore
 */
export function subscribeTurnState(callback: () => void): () => void {
  // Listen for storage events from other tabs
  window.addEventListener("storage", callback);

  // Also listen for custom events from same tab
  window.addEventListener("garmish-state-change", callback);

  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("garmish-state-change", callback);
  };
}

/**
 * Get current snapshot of turn state (for client)
 */
export function getTurnStateSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn("Failed to get game state snapshot:", error);
    return null;
  }
}

/**
 * Get server snapshot of turn state (for SSR)
 */
export function getServerTurnStateSnapshot(): string | null {
  return null;
}
