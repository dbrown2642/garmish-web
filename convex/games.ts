import { getAuthUserId } from "@convex-dev/auth/server";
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
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";

const actionValidator = v.union(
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
);

const aiPlanValidator = v.union(v.null(), v.object({
  goal: v.union(v.literal("attack"), v.literal("defend"), v.literal("reposition")),
  targetTile: v.union(v.literal("A"), v.literal("B"), v.literal("C"), v.null()),
  opponentStyle: v.union(v.literal("votes"), v.literal("tiles"), v.literal("mixed")),
  createdTurn: v.number(),
}));

function currentGame(game: Doc<"games">): boolean {
  return game.player1UserId !== undefined && game.attemptNumber !== undefined;
}

function gameState(game: Doc<"games">): GameState {
  return {
    pawn: game.pawn,
    tiles: game.tiles,
    scores: game.scores as GameState["scores"],
    winner: game.winner,
    lockouts: game.lockouts as GameState["lockouts"],
  };
}

function turnState(game: Doc<"games">): TurnState {
  return { gameState: gameState(game), phase: "p1-action", p1PendingAction: null };
}

function sameAction(left: Action, right: Action): boolean {
  if (left.type !== right.type) return false;
  if (left.type === "vote" && right.type === "vote") return left.direction === right.direction;
  if (left.type === "moveTile" && right.type === "moveTile") {
    return left.tileId === right.tileId && left.direction === right.direction;
  }
  return false;
}

function playerForUser(game: Doc<"games">, userId: Id<"users"> | null): 1 | 2 | null {
  if (!userId || !currentGame(game)) return null;
  if (game.player1UserId === userId) return 1;
  if (game.mode === "pvp" && game.player2UserId === userId) return 2;
  return null;
}

async function finishAttempt(
  ctx: MutationCtx,
  gameId: Id<"games">,
  game: Doc<"games">,
  p1Action: Action,
  p2Action: Action,
): Promise<void> {
  const { newState, lockout } = resolve(gameState(game), p1Action, p2Action);
  const nextAttempt = game.attemptNumber! + 1;
  await ctx.db.patch(gameId, {
    pawn: newState.pawn,
    tiles: newState.tiles,
    scores: newState.scores,
    winner: newState.winner,
    lockouts: newState.lockouts,
    turnNumber: game.turnNumber + (lockout ? 0 : 1),
    attemptNumber: nextAttempt,
    status: newState.winner === null ? "active" : "completed",
  });
  if (game.mode === "ai" && newState.winner === null) {
    await ctx.scheduler.runAfter(0, internal.games.executeAIMove, {
      gameId,
      attemptNumber: nextAttempt,
    });
  }
}

export const createGame = mutation({
  args: { mode: v.union(v.literal("pvp"), v.literal("ai")) },
  handler: async (ctx, { mode }): Promise<Id<"games">> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in before creating a game");
    const initialState = createInitialState();
    const gameId = await ctx.db.insert("games", {
      mode,
      player1UserId: userId,
      player2UserId: null,
      player1LastSeen: Date.now(),
      pawn: initialState.pawn,
      tiles: initialState.tiles,
      scores: initialState.scores,
      winner: null,
      lockouts: null,
      turnNumber: 0,
      attemptNumber: 0,
      status: mode === "ai" ? "active" : "waiting_for_p2",
    });
    if (mode === "ai") {
      await ctx.scheduler.runAfter(0, internal.games.executeAIMove, { gameId, attemptNumber: 0 });
    }
    return gameId;
  },
});

export const joinGame = mutation({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }): Promise<1 | 2> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in before joining a game");
    const game = await ctx.db.get(gameId);
    if (!game) throw new Error("Game not found");
    if (!currentGame(game)) throw new Error("This old game is no longer available");
    if (game.player1UserId === userId) {
      console.info("Game join: existing player 1", gameId);
      return 1;
    }
    if (game.mode !== "pvp") throw new Error("This game is against the AI");
    if (game.player2UserId === userId) {
      console.info("Game join: existing player 2", gameId);
      return 2;
    }
    if (game.player2UserId !== null || game.status !== "waiting_for_p2") {
      console.info("Game join: seat unavailable", gameId);
      throw new Error("Game is full");
    }
    await ctx.db.patch(gameId, {
      player2UserId: userId,
      player2LastSeen: Date.now(),
      status: "active",
    });
    console.info("Game join: player 2 claimed seat", gameId);
    return 2;
  },
});

export const heartbeat = mutation({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }): Promise<void> => {
    const userId = await getAuthUserId(ctx);
    const game = await ctx.db.get(gameId);
    if (!game || !currentGame(game)) return;
    const player = playerForUser(game, userId);
    if (player === 1) await ctx.db.patch(gameId, { player1LastSeen: Date.now() });
    if (player === 2) await ctx.db.patch(gameId, { player2LastSeen: Date.now() });
  },
});

export const submitAction = mutation({
  args: { gameId: v.id("games"), attemptNumber: v.number(), action: actionValidator },
  handler: async (ctx, { gameId, attemptNumber, action }): Promise<void> => {
    const userId = await getAuthUserId(ctx);
    const game = await ctx.db.get(gameId);
    if (!game || !currentGame(game)) throw new Error("Game not found");
    if (game.status !== "active" || game.winner !== null) throw new Error("Game is not active");
    const player = playerForUser(game, userId);
    if (!player) throw new Error("Not a player in this game");
    if (!getAvailableActions(turnState(game), player).some((valid) => sameAction(valid, action))) {
      throw new Error("Invalid action");
    }

    if (attemptNumber !== game.attemptNumber) throw new Error("Stale attempt");
    const existing = await ctx.db
      .query("actions")
      .withIndex("by_game_attempt_player", (q) =>
        q.eq("gameId", gameId).eq("attemptNumber", attemptNumber).eq("player", player),
      )
      .first();
    if (existing) await ctx.db.delete(existing._id);
    await ctx.db.insert("actions", {
      gameId,
      turnNumber: game.turnNumber,
      attemptNumber,
      player,
      action,
    });

    const opponent = await ctx.db
      .query("actions")
      .withIndex("by_game_attempt_player", (q) =>
        q.eq("gameId", gameId).eq("attemptNumber", attemptNumber).eq("player", player === 1 ? 2 : 1),
      )
      .first();
    if (opponent) {
      await finishAttempt(
        ctx,
        gameId,
        game,
        player === 1 ? action : opponent.action,
        player === 2 ? action : opponent.action,
      );
    }
  },
});

export const getGame = query({
  args: { gameId: v.string() },
  handler: async (ctx, { gameId }) => {
    const id = ctx.db.normalizeId("games", gameId);
    if (!id) return null;
    const game = await ctx.db.get(id);
    if (!game) return null;
    return {
      _id: game._id,
      mode: game.mode,
      pawn: game.pawn,
      tiles: game.tiles,
      scores: game.scores as GameState["scores"],
      winner: game.winner,
      lockouts: game.lockouts as GameState["lockouts"],
      turnNumber: game.turnNumber,
      attemptNumber: game.attemptNumber ?? null,
      status: currentGame(game) ? game.status : "retired",
      player2Joined: game.mode === "ai" || game.player2UserId != null,
      player1LastSeen: game.player1LastSeen ?? null,
      player2LastSeen: game.player2LastSeen ?? null,
    };
  },
});

export const getMyPlayer = query({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }): Promise<1 | 2 | null> => {
    const game = await ctx.db.get(gameId);
    return game ? playerForUser(game, await getAuthUserId(ctx)) : null;
  },
});

export const hasOpponentSubmitted = query({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }): Promise<boolean> => {
    const game = await ctx.db.get(gameId);
    if (!game || !currentGame(game)) return false;
    const player = playerForUser(game, await getAuthUserId(ctx));
    if (!player) return false;
    return (
      (await ctx.db
        .query("actions")
        .withIndex("by_game_attempt_player", (q) =>
          q.eq("gameId", gameId).eq("attemptNumber", game.attemptNumber).eq("player", player === 1 ? 2 : 1),
        )
        .first()) !== null
    );
  },
});

export const haveISubmitted = query({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }): Promise<boolean> => {
    const game = await ctx.db.get(gameId);
    if (!game || !currentGame(game)) return false;
    const player = playerForUser(game, await getAuthUserId(ctx));
    if (!player) return false;
    return (
      (await ctx.db
        .query("actions")
        .withIndex("by_game_attempt_player", (q) =>
          q.eq("gameId", gameId).eq("attemptNumber", game.attemptNumber).eq("player", player),
        )
        .first()) !== null
    );
  },
});

export const executeAIMove = internalAction({
  args: { gameId: v.id("games"), attemptNumber: v.number() },
  handler: async (ctx, { gameId, attemptNumber }): Promise<void> => {
    const game = await ctx.runQuery(internal.games.getGameForAI, { gameId });
    if (
      !game ||
      !currentGame(game) ||
      game.mode !== "ai" ||
      game.status !== "active" ||
      game.attemptNumber !== attemptNumber
    ) return;

    const history = await ctx.runQuery(internal.games.getGameHistory, { gameId });
    const { generateAIMove } = await import("~/lib/ai-player");
    const state = turnState(game);
    let action: Action;
    let plan = game.aiPlan ?? null;
    try {
      const decision = await generateAIMove(state, history, plan, game.turnNumber);
      action = decision.move;
      plan = decision.plan;
    } catch (error) {
      console.error("AI move generation failed:", error);
      const available = getAvailableActions(state, 2);
      if (available.length === 0) return;
      action = available[Math.floor(Math.random() * available.length)];
    }
    await ctx.runMutation(internal.games.submitAIAction, { gameId, attemptNumber, action, plan });
  },
});

export const getGameForAI = internalQuery({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }) => await ctx.db.get(gameId),
});

export const getGameHistory = internalQuery({
  args: { gameId: v.id("games") },
  handler: async (ctx, { gameId }) => {
    const actions = await ctx.db
      .query("actions")
      .withIndex("by_game", (q) => q.eq("gameId", gameId))
      .collect();
    const attempts = new Map<number, { p1?: Action; p2?: Action }>();
    for (const action of actions) {
      if (action.attemptNumber === undefined) continue;
      const attempt = attempts.get(action.attemptNumber) ?? {};
      if (action.player === 1) attempt.p1 = action.action;
      else attempt.p2 = action.action;
      attempts.set(action.attemptNumber, attempt);
    }
    let state = createInitialState();
    let turnNumber = 0;
    const history: Array<{
      turnNumber: number;
      p1Action: Action;
      p2Action: Action;
      outcome: string;
    }> = [];
    for (const [, attempt] of [...attempts].sort(([a], [b]) => a - b)) {
      if (!attempt.p1 || !attempt.p2) continue;
      const previous = state;
      const result = resolve(previous, attempt.p1, attempt.p2);
      state = result.newState;
      const scoredTile = state.tiles.find(
        (tile) =>
          tile.scored &&
          !previous.tiles.find(
            (oldTile: Tile) => oldTile.id === tile.id && oldTile.player === tile.player && oldTile.scored,
          ),
      );
      const outcome = result.lockout
        ? "LOCKOUT"
        : scoredTile
          ? `pawn (${state.pawn.x},${state.pawn.y}), ${scoredTile.player === 1 ? "OPP" : "YOU"} SCORED ${scoredTile.id}`
          : `pawn (${state.pawn.x},${state.pawn.y})`;
      history.push({ turnNumber, p1Action: attempt.p1, p2Action: attempt.p2, outcome });
      if (!result.lockout) turnNumber++;
    }
    return history;
  },
});

export const submitAIAction = internalMutation({
  args: { gameId: v.id("games"), attemptNumber: v.number(), action: actionValidator, plan: v.optional(aiPlanValidator) },
  handler: async (ctx, { gameId, attemptNumber, action, plan }): Promise<void> => {
    const game = await ctx.db.get(gameId);
    if (
      !game ||
      !currentGame(game) ||
      game.mode !== "ai" ||
      game.status !== "active" ||
      game.attemptNumber !== attemptNumber
    ) return;
    if (!getAvailableActions(turnState(game), 2).some((valid) => sameAction(valid, action))) {
      throw new Error("AI action is no longer valid");
    }
    const existing = await ctx.db
      .query("actions")
      .withIndex("by_game_attempt_player", (q) =>
        q.eq("gameId", gameId).eq("attemptNumber", attemptNumber).eq("player", 2),
      )
      .first();
    if (existing) return;
    if (plan) await ctx.db.patch(gameId, { aiPlan: plan });
    await ctx.db.insert("actions", {
      gameId,
      turnNumber: game.turnNumber,
      attemptNumber,
      player: 2,
      action,
    });
    const p1 = await ctx.db
      .query("actions")
      .withIndex("by_game_attempt_player", (q) =>
        q.eq("gameId", gameId).eq("attemptNumber", attemptNumber).eq("player", 1),
      )
      .first();
    if (p1) await finishAttempt(ctx, gameId, game, p1.action, action);
  },
});
