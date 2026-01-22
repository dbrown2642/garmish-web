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
  } catch (error) {
    console.warn("Failed to clear game state:", error);
  }
}
