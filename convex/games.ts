import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { HISTORY_SIZE } from "~/lib/ai-policy";
import type { Player } from "~/lib/engine";
import {
  actionKey,
  clearExhaustedLockouts,
  createInitialState,
  legalActions,
  resolve,
  winner,
  type Action,
  type GameState,
} from "~/lib/engine";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { actionValidator, aiPlanValidator } from "./schema";

function currentGame(game: Doc<"games">): boolean {
  return game.player1UserId !== undefined && game.attemptNumber !== undefined;
}

function gameState(game: Doc<"games">): GameState {
  return clearExhaustedLockouts({ pawn: game.pawn, tiles: game.tiles, lockouts: game.lockouts });
}

function playerForUser(game: Doc<"games">, userId: Id<"users"> | null): 1 | 2 | null {
  if (!userId || !currentGame(game)) return null;
  if (game.player1UserId === userId) return 1;
  if (game.mode === "pvp" && game.player2UserId === userId) return 2;
  return null;
}

function pendingAction(ctx: QueryCtx, game: Doc<"games">) {
  return ctx.db
    .query("actions")
    .withIndex("by_game_attempt", (q) =>
      q.eq("gameId", game._id).eq("attemptNumber", game.attemptNumber),
    )
    .first();
}

async function submit(ctx: MutationCtx, game: Doc<"games">, player: Player, action: Action) {
  const state = gameState(game);
  if (!legalActions(state, player).some((valid) => actionKey(valid) === actionKey(action)))
    throw new Error("Invalid action");
  const gameId = game._id;
  const attemptNumber = game.attemptNumber!;
  const pending = await pendingAction(ctx, game);
  if (pending?.player === player) {
    if (game.mode === "pvp" || player === 1) await ctx.db.patch(pending._id, { action });
    return;
  }
  const row = { gameId, turnNumber: game.turnNumber, attemptNumber, player, action };
  if (!pending) {
    await ctx.db.insert("actions", row);
    return;
  }
  const { newState, lockout } =
    player === 1 ? resolve(state, action, pending.action) : resolve(state, pending.action, action);
  const scored = newState.tiles.find((tile, i) => tile.scored && !state.tiles[i].scored);
  const { x, y } = newState.pawn;
  const outcome = lockout
    ? "LOCKOUT"
    : `pawn (${x},${y})` + (scored ? `, Player ${scored.player} scored ${scored.id}` : "");
  await ctx.db.insert("actions", { ...row, outcome });
  const completed = winner(newState) !== null;
  await ctx.db.patch(gameId, {
    ...newState,
    scores: undefined,
    winner: undefined,
    turnNumber: game.turnNumber + (lockout ? 0 : 1),
    attemptNumber: attemptNumber + 1,
    status: completed ? "completed" : "active",
  });
  if (game.mode === "ai" && !completed) {
    await ctx.scheduler.runAfter(0, internal.games.executeAIMove, {
      gameId,
      attemptNumber: attemptNumber + 1,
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
      ...initialState,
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
    if (game.status !== "active") throw new Error("Game is not active");
    const player = playerForUser(game, userId);
    if (!player) throw new Error("Not a player in this game");
    if (attemptNumber !== game.attemptNumber) throw new Error("Stale attempt");
    await submit(ctx, game, player, action);
  },
});

export const getGame = query({
  args: { gameId: v.string() },
  handler: async (ctx, { gameId }) => {
    const id = ctx.db.normalizeId("games", gameId);
    if (!id) return null;
    const game = await ctx.db.get(id);
    if (!game) return null;
    const player = playerForUser(game, await getAuthUserId(ctx));
    const pending = player && game.status === "active" ? await pendingAction(ctx, game) : null;
    return {
      _id: game._id,
      mode: game.mode,
      ...gameState(game),
      player,
      submitted: pending?.player === player,
      opponentSubmitted: pending !== null && pending.player !== player,
      opponentLastSeen:
        player === 1
          ? (game.player2LastSeen ?? null)
          : player === 2
            ? (game.player1LastSeen ?? null)
            : null,
      turnNumber: game.turnNumber,
      attemptNumber: game.attemptNumber ?? null,
      status: currentGame(game) ? game.status : ("retired" as const),
    };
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
    )
      return;

    const history = await ctx.runQuery(internal.games.getGameHistory, { gameId, attemptNumber });
    const { generateAIMove } = await import("~/lib/ai-player");
    const state = gameState(game);
    let action: Action;
    let plan = game.aiPlan ?? null;
    try {
      const decision = await generateAIMove(state, history, plan, game.turnNumber);
      action = decision.move;
      plan = decision.plan;
    } catch (error) {
      console.error("AI move generation failed:", error);
      const available = legalActions(state, 2);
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
  args: { gameId: v.id("games"), attemptNumber: v.number() },
  handler: async (ctx, { gameId, attemptNumber }) => {
    // Each completed attempt has two rows. Exclude pending choices even if the human moved first.
    const rows = await ctx.db
      .query("actions")
      .withIndex("by_game_attempt", (q) =>
        q
          .eq("gameId", gameId)
          .gte("attemptNumber", Math.max(0, attemptNumber - HISTORY_SIZE))
          .lt("attemptNumber", attemptNumber),
      )
      .collect();
    const history = [];
    for (let i = 1; i < rows.length; i += 2) {
      const first = rows[i - 1],
        second = rows[i];
      const [p1, p2] = first.player === 1 ? [first, second] : [second, first];
      history.push({
        p1Action: p1.action,
        p2Action: p2.action,
        outcome: first.outcome ?? second.outcome ?? "",
      });
    }
    return history;
  },
});

export const submitAIAction = internalMutation({
  args: {
    gameId: v.id("games"),
    attemptNumber: v.number(),
    action: actionValidator,
    plan: v.optional(v.union(v.null(), aiPlanValidator)),
  },
  handler: async (ctx, { gameId, attemptNumber, action, plan }): Promise<void> => {
    const game = await ctx.db.get(gameId);
    if (
      !game ||
      !currentGame(game) ||
      game.mode !== "ai" ||
      game.status !== "active" ||
      game.attemptNumber !== attemptNumber
    )
      return;
    await submit(ctx, game, 2, action);
    if (plan) await ctx.db.patch(gameId, { aiPlan: plan });
  },
});
