import { v } from "convex/values";
import {
  createInitialState,
  getAvailableActions,
  resolve,
  type Action,
  type GameState,
  type Tile,
  type TurnState,
} from "~/lib/engine";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, mutation, query } from "./_generated/server";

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
    mode: v.union(v.literal("pvp"), v.literal("ai")),
  },
  handler: async (ctx, { sessionId, mode }): Promise<Id<"games">> => {
    const initialState = createInitialState();

    const gameId = await ctx.db.insert("games", {
      mode,
      player1SessionId: sessionId,
      player2SessionId: mode === "ai" ? "ai" : null,
      pawn: initialState.pawn,
      tiles: initialState.tiles,
      scores: initialState.scores,
      winner: initialState.winner,
      lockouts: initialState.lockouts,
      turnNumber: 0,
      status: mode === "ai" ? "active" : "waiting_for_p2",
    });

    // If AI mode, trigger AI move for turn 0
    if (mode === "ai") {
      await ctx.scheduler.runAfter(0, internal.games.executeAIMove, {
        gameId,
        turnNumber: 0,
      });
    }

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

      const newTurnNumber = game.turnNumber + 1;

      // Update game state
      await ctx.db.patch(gameId, {
        pawn: newState.pawn,
        tiles: newState.tiles,
        scores: newState.scores,
        winner: newState.winner,
        lockouts: newState.lockouts,
        turnNumber: newTurnNumber,
        status: newState.winner !== null ? "completed" : "active",
      });

      // Keep actions as history (no longer deleting)

      // If AI mode and game not over, trigger AI move for next turn
      if (game.mode === "ai" && newState.winner === null) {
        await ctx.scheduler.runAfter(0, internal.games.executeAIMove, {
          gameId,
          turnNumber: newTurnNumber,
        });
      }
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

// ============================================================================
// AI PLAYER
// ============================================================================

/**
 * Execute an AI move for Player 2.
 * This is triggered automatically when a turn starts in AI mode.
 */
export const executeAIMove = internalAction({
  args: {
    gameId: v.id("games"),
    turnNumber: v.number(),
  },
  handler: async (ctx, { gameId, turnNumber }) => {
    // Get current game state by running a mutation
    const game = await ctx.runMutation(internal.games.getGameForAI, { gameId });

    if (!game) {
      console.error("AI: Game not found:", gameId);
      return;
    }

    // Verify this is still the correct turn
    if (game.turnNumber !== turnNumber) {
      console.log("AI: Turn already resolved, skipping");
      return;
    }

    // Verify game is still active
    if (game.winner !== null) {
      console.log("AI: Game already over, skipping");
      return;
    }

    // Get game history
    const history = await ctx.runMutation(internal.games.getGameHistory, { gameId });

    // Generate AI move
    const { generateAIMove } = await import("~/lib/ai-player");
    const turnState = gameStateToTurnState(game);

    try {
      const aiMove = await generateAIMove(turnState, history, gameId);

      // Submit AI action
      await ctx.runMutation(internal.games.submitAIAction, {
        gameId,
        turnNumber,
        action: aiMove,
      });
    } catch (error) {
      console.error("AI move generation failed:", error);

      // Fallback: submit random valid move
      const availableActions = getAvailableActions(turnState, 2);
      if (availableActions.length > 0) {
        const randomAction = availableActions[Math.floor(Math.random() * availableActions.length)];
        await ctx.runMutation(internal.games.submitAIAction, {
          gameId,
          turnNumber,
          action: randomAction,
        });
      }
    }
  },
});

/**
 * Internal query to get game state for AI processing.
 */
export const getGameForAI = internalMutation({
  args: {
    gameId: v.id("games"),
  },
  handler: async (ctx, { gameId }) => {
    return await ctx.db.get(gameId);
  },
});

/**
 * Internal query to get game history for AI processing.
 */
export const getGameHistory = internalMutation({
  args: {
    gameId: v.id("games"),
  },
  handler: async (ctx, { gameId }) => {
    const game = await ctx.db.get(gameId);
    if (!game) return [];

    const actions = await ctx.db
      .query("actions")
      .withIndex("by_game", (q) => q.eq("gameId", gameId))
      .collect();

    // Group by turn number
    const turnMap = new Map<number, { p1?: Action; p2?: Action }>();
    for (const action of actions) {
      if (!turnMap.has(action.turnNumber)) {
        turnMap.set(action.turnNumber, {});
      }
      const turn = turnMap.get(action.turnNumber)!;
      if (action.player === 1) {
        turn.p1 = action.action;
      } else {
        turn.p2 = action.action;
      }
    }

    // Build history by replaying game from initial state
    let currentState = createInitialState();
    const history = [];

    for (const [turnNumber, turn] of Array.from(turnMap.entries()).sort(([a], [b]) => a - b)) {
      if (!turn.p1 || !turn.p2) continue; // Skip incomplete turns

      const result = resolve(currentState, turn.p1, turn.p2);

      // Determine outcome
      let outcome: string;
      if (result.lockout) {
        outcome = "LOCKOUT";
      } else {
        const newState = result.newState;
        const scoredTile = newState.tiles.find(
          (t) =>
            t.scored &&
            !currentState.tiles.find(
              (oldT: Tile) => oldT.id === t.id && oldT.player === t.player && oldT.scored,
            ),
        );

        if (scoredTile) {
          outcome = `pawn (${newState.pawn.x},${newState.pawn.y}), ${scoredTile.player === 1 ? "OPP" : "YOU"} SCORED ${scoredTile.id}`;
        } else {
          outcome = `pawn (${newState.pawn.x},${newState.pawn.y})`;
        }

        currentState = newState;
      }

      history.push({
        turnNumber,
        p1Action: turn.p1,
        p2Action: turn.p2,
        outcome,
      });
    }

    return history;
  },
});

/**
 * Internal mutation to submit an AI action.
 * Similar to submitAction but bypasses session validation.
 */
export const submitAIAction = internalMutation({
  args: {
    gameId: v.id("games"),
    turnNumber: v.number(),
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
  handler: async (ctx, { gameId, turnNumber, action }) => {
    const game = await ctx.db.get(gameId);
    if (!game) {
      throw new Error("Game not found");
    }

    // Verify turn number matches
    if (game.turnNumber !== turnNumber) {
      console.log("AI: Turn number mismatch, skipping submission");
      return;
    }

    // Check if AI (player 2) already submitted for this turn
    const existingAction = await ctx.db
      .query("actions")
      .withIndex("by_game_turn_player", (q) =>
        q.eq("gameId", gameId).eq("turnNumber", turnNumber).eq("player", 2),
      )
      .first();

    if (existingAction) {
      console.log("AI: Already submitted for this turn, skipping");
      return;
    }

    // Store the AI action
    await ctx.db.insert("actions", {
      gameId,
      turnNumber,
      player: 2,
      action: action as Action,
    });

    // Check if both players have now submitted
    const p1Action = await ctx.db
      .query("actions")
      .withIndex("by_game_turn_player", (q) =>
        q.eq("gameId", gameId).eq("turnNumber", turnNumber).eq("player", 1),
      )
      .first();

    // If both submitted, resolve the turn
    if (p1Action) {
      const { newState } = resolve(
        gameStateToTurnState(game).gameState,
        p1Action.action,
        action as Action,
      );

      const newTurnNumber = turnNumber + 1;

      // Update game state
      await ctx.db.patch(gameId, {
        pawn: newState.pawn,
        tiles: newState.tiles,
        scores: newState.scores,
        winner: newState.winner,
        lockouts: newState.lockouts,
        turnNumber: newTurnNumber,
        status: newState.winner !== null ? "completed" : "active",
      });

      // Keep actions as history (no longer deleting)

      // If game not over, trigger AI move for next turn
      if (newState.winner === null) {
        await ctx.scheduler.runAfter(0, internal.games.executeAIMove, {
          gameId,
          turnNumber: newTurnNumber,
        });
      }
    }
  },
});
