import { v } from "convex/values";
import {
  createInitialState,
  getAvailableActions,
  resolve,
  type Action,
  type GameState,
  type TurnState,
} from "~/lib/engine";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";

// ============================================================================
// MUTATIONS
// ============================================================================

/**
 * Create a new game.
 * The creator becomes Player 1.
 */
export const createGame = mutation({
  args: {
    sessionId: v.string(),
  },
  handler: async (ctx, { sessionId }): Promise<Id<"games">> => {
    const initialState = createInitialState();

    const gameId = await ctx.db.insert("games", {
      player1SessionId: sessionId,
      player2SessionId: null,
      pawn: initialState.pawn,
      tiles: initialState.tiles,
      scores: initialState.scores,
      winner: initialState.winner,
      lockouts: initialState.lockouts,
      turnNumber: 0,
      status: "waiting_for_p2",
    });

    return gameId;
  },
});

/**
 * Join a game as Player 2.
 * Can only join if P2 slot is empty and you're not P1.
 */
export const joinGame = mutation({
  args: {
    gameId: v.id("games"),
    sessionId: v.string(),
  },
  handler: async (ctx, { gameId, sessionId }): Promise<{ success: boolean; player: 1 | 2 }> => {
    const game = await ctx.db.get(gameId);
    if (!game) {
      throw new Error("Game not found");
    }

    // Already Player 1
    if (game.player1SessionId === sessionId) {
      return { success: true, player: 1 };
    }

    // Already Player 2
    if (game.player2SessionId === sessionId) {
      return { success: true, player: 2 };
    }

    // P2 slot taken
    if (game.player2SessionId !== null) {
      throw new Error("Game is full");
    }

    // Claim P2 slot
    await ctx.db.patch(gameId, {
      player2SessionId: sessionId,
      status: "active",
    });

    return { success: true, player: 2 };
  },
});

/**
 * Submit an action for the current turn.
 * If both players have submitted, resolves the turn.
 */
export const submitAction = mutation({
  args: {
    gameId: v.id("games"),
    sessionId: v.string(),
    action: v.union(
      v.object({
        type: v.literal("vote"),
        direction: v.union(v.literal("U"), v.literal("D"), v.literal("L"), v.literal("R")),
      }),
      v.object({
        type: v.literal("moveTile"),
        tileId: v.union(v.literal("A"), v.literal("B"), v.literal("C")),
        direction: v.union(
          v.literal("U"),
          v.literal("D"),
          v.literal("L"),
          v.literal("R"),
          v.literal("UL"),
          v.literal("UR"),
          v.literal("DL"),
          v.literal("DR"),
        ),
      }),
    ),
  },
  handler: async (ctx, { gameId, sessionId, action }): Promise<void> => {
    const game = await ctx.db.get(gameId);
    if (!game) {
      throw new Error("Game not found");
    }

    if (game.status !== "active") {
      throw new Error("Game is not active");
    }

    if (game.winner !== null) {
      throw new Error("Game is already over");
    }

    // Determine which player this is
    let player: 1 | 2;
    if (game.player1SessionId === sessionId) {
      player = 1;
    } else if (game.player2SessionId === sessionId) {
      player = 2;
    } else {
      throw new Error("Not a player in this game");
    }

    // Validate action using engine.ts
    const turnState = gameStateToTurnState(game);
    const availableActions = getAvailableActionsForPlayer(turnState, player);
    const isValid = isActionValid(action, availableActions);

    if (!isValid) {
      throw new Error("Invalid action");
    }

    // Check if this player has already submitted for this turn
    const existingAction = await ctx.db
      .query("actions")
      .withIndex("by_game_turn_player", (q) =>
        q.eq("gameId", gameId).eq("turnNumber", game.turnNumber).eq("player", player),
      )
      .first();

    // If already submitted, replace it (allows changing mind before opponent submits)
    if (existingAction) {
      await ctx.db.delete(existingAction._id);
    }

    // Store the action
    await ctx.db.insert("actions", {
      gameId,
      turnNumber: game.turnNumber,
      player,
      action: action as Action,
    });

    // Check if both players have now submitted
    const allActions = await ctx.db
      .query("actions")
      .withIndex("by_game_turn", (q) => q.eq("gameId", gameId).eq("turnNumber", game.turnNumber))
      .collect();

    const p1Action = allActions.find((a) => a.player === 1);
    const p2Action = allActions.find((a) => a.player === 2);

    // If both submitted, resolve the turn
    if (p1Action && p2Action) {
      const { newState } = resolve(
        gameStateToTurnState(game).gameState,
        p1Action.action,
        p2Action.action,
      );

      // Update game state
      await ctx.db.patch(gameId, {
        pawn: newState.pawn,
        tiles: newState.tiles,
        scores: newState.scores,
        winner: newState.winner,
        lockouts: newState.lockouts,
        turnNumber: game.turnNumber + 1,
        status: newState.winner !== null ? "completed" : "active",
      });

      // Delete the resolved actions
      await ctx.db.delete(p1Action._id);
      await ctx.db.delete(p2Action._id);
    }
  },
});

/**
 * Reset the game for a rematch.
 * Keeps the same players and game ID.
 */
export const rematch = mutation({
  args: {
    gameId: v.id("games"),
    sessionId: v.string(),
  },
  handler: async (ctx, { gameId, sessionId }): Promise<void> => {
    const game = await ctx.db.get(gameId);
    if (!game) {
      throw new Error("Game not found");
    }

    // Verify this is a player in the game
    if (game.player1SessionId !== sessionId && game.player2SessionId !== sessionId) {
      throw new Error("Not a player in this game");
    }

    // Delete all actions for this game
    const actions = await ctx.db
      .query("actions")
      .withIndex("by_game", (q) => q.eq("gameId", gameId))
      .collect();

    for (const action of actions) {
      await ctx.db.delete(action._id);
    }

    // Reset game state
    const initialState = createInitialState();
    await ctx.db.patch(gameId, {
      pawn: initialState.pawn,
      tiles: initialState.tiles,
      scores: initialState.scores,
      winner: initialState.winner,
      lockouts: initialState.lockouts,
      turnNumber: 0,
      status: "active",
    });
  },
});

// ============================================================================
// QUERIES
// ============================================================================

/**
 * Get a game by ID.
 */
export const getGame = query({
  args: {
    gameId: v.id("games"),
  },
  handler: async (ctx, { gameId }) => {
    const game = await ctx.db.get(gameId);
    return game;
  },
});

/**
 * Determine which player you are in a game.
 * Returns 1, 2, or null if you're not a player.
 */
export const getMyPlayer = query({
  args: {
    gameId: v.id("games"),
    sessionId: v.string(),
  },
  handler: async (ctx, { gameId, sessionId }): Promise<1 | 2 | null> => {
    const game = await ctx.db.get(gameId);
    if (!game) return null;

    if (game.player1SessionId === sessionId) return 1;
    if (game.player2SessionId === sessionId) return 2;
    return null;
  },
});

/**
 * Check if the opponent has submitted their action for the current turn.
 * Used to show "waiting for opponent" indicator.
 */
export const hasOpponentSubmitted = query({
  args: {
    gameId: v.id("games"),
    sessionId: v.string(),
  },
  handler: async (ctx, { gameId, sessionId }): Promise<boolean> => {
    const game = await ctx.db.get(gameId);
    if (!game) return false;

    // Determine which player you are
    let myPlayer: 1 | 2;
    if (game.player1SessionId === sessionId) {
      myPlayer = 1;
    } else if (game.player2SessionId === sessionId) {
      myPlayer = 2;
    } else {
      return false;
    }

    const opponentPlayer = myPlayer === 1 ? 2 : 1;

    // Check if opponent has submitted for current turn
    const opponentAction = await ctx.db
      .query("actions")
      .withIndex("by_game_turn_player", (q) =>
        q.eq("gameId", gameId).eq("turnNumber", game.turnNumber).eq("player", opponentPlayer),
      )
      .first();

    return opponentAction !== null;
  },
});

/**
 * Check if you have submitted your action for the current turn.
 */
export const haveISubmitted = query({
  args: {
    gameId: v.id("games"),
    sessionId: v.string(),
  },
  handler: async (ctx, { gameId, sessionId }): Promise<boolean> => {
    const game = await ctx.db.get(gameId);
    if (!game) return false;

    // Determine which player you are
    let myPlayer: 1 | 2;
    if (game.player1SessionId === sessionId) {
      myPlayer = 1;
    } else if (game.player2SessionId === sessionId) {
      myPlayer = 2;
    } else {
      return false;
    }

    // Check if I have submitted for current turn
    const myAction = await ctx.db
      .query("actions")
      .withIndex("by_game_turn_player", (q) =>
        q.eq("gameId", gameId).eq("turnNumber", game.turnNumber).eq("player", myPlayer),
      )
      .first();

    return myAction !== null;
  },
});

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Convert Convex game document to TurnState for validation.
 *
 * TODO: Tech debt - Remove after localStorage migration is complete.
 * TurnState is a localStorage abstraction for sequential turns (P1 then P2).
 * Convex uses simultaneous submission model and doesn't need phase/p1PendingAction.
 * After migration, refactor validation to work directly on GameState.
 */
function gameStateToTurnState(game: {
  pawn: { x: number; y: number };
  tiles: Array<{
    id: "A" | "B" | "C";
    player: 1 | 2;
    position: { x: number; y: number };
    scored: boolean;
  }>;
  scores: { 1: number; 2: number };
  winner: 1 | 2 | null;
  lockouts: GameState["lockouts"];
}): TurnState {
  return {
    gameState: {
      pawn: game.pawn,
      tiles: game.tiles,
      scores: game.scores,
      winner: game.winner,
      lockouts: game.lockouts,
    },
    // Phase is unused in Convex - both players submit simultaneously
    phase: "p1-action",
    p1PendingAction: null,
  };
}

/**
 * Get available actions for a player using engine.ts logic.
 *
 * TODO: Tech debt - Remove wrapper after localStorage migration.
 * After migration, call getAvailableActions directly with GameState.
 */
function getAvailableActionsForPlayer(turnState: TurnState, player: 1 | 2): Action[] {
  return getAvailableActions(turnState, player);
}

/**
 * Check if an action is valid.
 */
function isActionValid(action: Action, availableActions: Action[]): boolean {
  return availableActions.some((a) => {
    if (a.type !== action.type) return false;

    if (a.type === "vote" && action.type === "vote") {
      return a.direction === action.direction;
    }

    if (a.type === "moveTile" && action.type === "moveTile") {
      return a.tileId === action.tileId && a.direction === action.direction;
    }

    return false;
  });
}
