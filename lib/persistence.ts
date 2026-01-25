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

function getStorageKey(gameId: string): string {
  return `garmish-game-${gameId}`;
}

/**
 * Save current turn state to localStorage
 */
export function saveTurnState(gameId: string, turnState: TurnState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getStorageKey(gameId), JSON.stringify(turnState));
    // Trigger custom event to notify same-tab listeners
    window.dispatchEvent(new Event(`garmish-state-change-${gameId}`));
  } catch (error) {
    // Silently fail if localStorage unavailable (SSR, private browsing, etc)
    console.warn("Failed to save game state:", error);
  }
}

/**
 * Load saved turn state from localStorage
 */
export function loadTurnState(gameId: string): TurnState | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = localStorage.getItem(getStorageKey(gameId));
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    console.warn("Failed to load game state:", error);
    return null;
  }
}

/**
 * Clear saved turn state
 */
export function clearTurnState(gameId: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(getStorageKey(gameId));
    // Trigger storage event listeners
    window.dispatchEvent(new Event("storage"));
  } catch (error) {
    console.warn("Failed to clear game state:", error);
  }
}

/**
 * Subscribe to turn state changes for useSyncExternalStore
 */
export function subscribeTurnState(gameId: string, callback: () => void): () => void {
  const eventName = `garmish-state-change-${gameId}`;

  // Listen for storage events from other tabs
  window.addEventListener("storage", callback);

  // Also listen for custom events from same tab
  window.addEventListener(eventName, callback);

  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(eventName, callback);
  };
}

/**
 * Get current snapshot of turn state (for client)
 */
export function getTurnStateSnapshot(gameId: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(getStorageKey(gameId));
  } catch (error) {
    console.warn("Failed to get game state snapshot:", error);
    return null;
  }
}

/**
 * Get server snapshot of turn state (for SSR)
 */
export function getServerTurnStateSnapshot(gameId: string): string | null {
  return null;
}
