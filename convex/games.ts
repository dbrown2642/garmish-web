import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { chooseAction, describeOutcome, HISTORY_SIZE, POLICIES, type Attempt } from "../lib/ai";
import {
  ALL_DIRECTIONS,
  CARDINAL_DIRECTIONS,
  clearExhaustedLockouts,
  createInitialState,
  isLegal,
  resolve,
  RULES_VERSION,
  TILE_IDS,
  winner,
  type Action,
  type BlockedMove,
  type GameState,
} from "../lib/engine";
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
import { actionValidator, aiMetadata, aiPlanValidator } from "./schema";

const attemptArgs = { gameId: v.id("games"), attemptNumber: v.number() };
type CurrentGame = Doc<"games"> & { attemptNumber: number };

function currentGame(game: Doc<"games">): game is CurrentGame {
  return game.player1UserId !== undefined && game.attemptNumber !== undefined;
}
function activeAI(game: Doc<"games"> | null, attemptNumber: number): game is CurrentGame {
  return (
    !!game &&
    currentGame(game) &&
    game.mode === "ai" &&
    game.status === "active" &&
    game.attemptNumber === attemptNumber
  );
}

function legacyBlocks(game: Doc<"games">) {
  const moves: BlockedMove[] = [];
  for (const player of [1, 2] as const) {
    const locks = game.lockouts?.[player];
    if (!locks) continue;
    for (const direction of CARDINAL_DIRECTIONS) {
      if (locks.pawn?.includes(direction))
        moves.push({ player, action: { type: "vote", direction } });
    }
    for (const tileId of TILE_IDS)
      for (const direction of ALL_DIRECTIONS) {
        if (locks.tiles?.[tileId]?.includes(direction))
          moves.push({ player, action: { type: "moveTile", tileId, direction } });
      }
  }
  return moves;
}

function gameState(game: Doc<"games">): GameState {
  return clearExhaustedLockouts({
    pawn: game.pawn,
    tiles: game.tiles,
    blocked: game.blocked ?? legacyBlocks(game),
  });
}

function playerForUser(game: Doc<"games">, userId: Id<"users"> | null): 1 | 2 | null {
  if (!userId || !currentGame(game)) return null;
  if (game.player1UserId === userId) return 1;
  if (game.mode === "pvp" && game.player2UserId === userId) return 2;
  return null;
}

async function pendingAction(ctx: QueryCtx, game: Doc<"games">) {
  if (game.pending || game.rulesVersion !== undefined) return game.pending;
  return ctx.db
    .query("actions")
    .withIndex("by_game_attempt", (q) =>
      q.eq("gameId", game._id).eq("attemptNumber", game.attemptNumber),
    )
    .first();
}

export async function recentAttempts(
  ctx: QueryCtx,
  gameId: Id<"games">,
  attemptNumber: number,
): Promise<Attempt[]> {
  const start = Math.max(0, attemptNumber - HISTORY_SIZE);
  const rows = await ctx.db
    .query("attempts")
    .withIndex("by_game_attempt", (q) =>
      q.eq("gameId", gameId).gte("attemptNumber", start).lt("attemptNumber", attemptNumber),
    )
    .collect();
  const history = rows.map(({ p1Action, p2Action, outcome }) => ({ p1Action, p2Action, outcome }));
  const end = rows[0]?.attemptNumber ?? attemptNumber;
  if (start === end) return history;
  // Games started before the attempts table may span both formats.
  const old = await ctx.db
    .query("actions")
    .withIndex("by_game_attempt", (q) =>
      q.eq("gameId", gameId).gte("attemptNumber", start).lt("attemptNumber", end),
    )
    .collect();
  const legacy: Attempt[] = [];
  for (let i = 1; i < old.length; i++) {
    const a = old[i - 1],
      b = old[i];
    if (a.attemptNumber !== b.attemptNumber || a.player === b.player) continue;
    const [p1, p2] = a.player === 1 ? [a, b] : [b, a];
    legacy.push({
      p1Action: p1.action,
      p2Action: p2.action,
      outcome: a.outcome ?? b.outcome ?? "",
    });
  }
  return legacy.concat(history);
}

async function finish(
  ctx: MutationCtx,
  game: CurrentGame,
  p1Action: Action,
  p2Action: Action,
  ai?: Doc<"attempts">["ai"],
) {
  const state = gameState(game);
  const { newState, lockout } = resolve(state, p1Action, p2Action);
  const { attemptNumber, turnNumber } = game;
  await ctx.db.insert("attempts", {
    gameId: game._id,
    attemptNumber,
    turnNumber,
    rulesVersion: RULES_VERSION,
    p1Action,
    p2Action,
    outcome: describeOutcome(state, newState, lockout),
    ai,
  });
  await ctx.db.patch(game._id, {
    ...newState,
    pending: undefined,
    ...(!ai?.planner && game.aiPlan ? { aiPlan: undefined } : {}),
    scores: undefined,
    lockouts: undefined,
    winner: undefined,
    rulesVersion: RULES_VERSION,
    attemptNumber: attemptNumber + 1,
    turnNumber: turnNumber + (lockout ? 0 : 1),
    status: winner(newState) ? "completed" : "active",
  });
}

function policy() {
  const configured = process.env.AI_PLAYER_POLICY;
  return configured === "jev" ? "jev" : (POLICIES.find((p) => p === configured) ?? "adaptive");
}

async function finishLocally(ctx: MutationCtx, game: CurrentGame, human: Action) {
  const history = await recentAttempts(ctx, game._id, game.attemptNumber);
  const requested = policy();
  const local = requested === "jev" ? "adaptive" : requested;
  const move = chooseAction(
    gameState(game),
    2,
    history.map((h) => h.p1Action),
    Math.random,
    local,
  );
  await finish(ctx, game, human, move, { requested, policy: local, model: null, planner: null });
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
      rulesVersion: RULES_VERSION,
      turnNumber: 0,
      attemptNumber: 0,
      status: mode === "ai" ? "active" : "waiting_for_p2",
    });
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
      return 1;
    }
    if (game.mode !== "pvp") throw new Error("This game is against the AI");
    if (game.player2UserId === userId) {
      return 2;
    }
    if (game.player2UserId !== null || game.status !== "waiting_for_p2") {
      throw new Error("Game is full");
    }
    await ctx.db.patch(gameId, {
      player2UserId: userId,
      player2LastSeen: Date.now(),
      status: "active",
    });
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
    if (!isLegal(gameState(game), player, action)) throw new Error("Invalid action");
    const pending = await pendingAction(ctx, game);
    if (pending?.player === player) return;
    if (pending) {
      const [p1, p2] = player === 1 ? [action, pending.action] : [pending.action, action];
      return finish(ctx, game, p1, p2);
    }
    if (game.mode === "ai") {
      const planner = process.env.AI_PLANNER_ENABLED === "1";
      if (!process.env.AI_GATEWAY_API_KEY || (policy() !== "jev" && !planner))
        return finishLocally(ctx, game, action);
      const args = { gameId, attemptNumber };
      await ctx.scheduler.runAfter(0, internal.games.executeAIMove, args);
      // Scheduled mutations retry transient failures. A late model response loses the race.
      await ctx.scheduler.runAfter(planner ? 40000 : 8000, internal.games.fallbackAI, args);
    }
    await ctx.db.patch(gameId, { pending: { player, action }, rulesVersion: RULES_VERSION });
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
      needsRecovery: game.mode === "ai" && game.rulesVersion === undefined && pending?.player === 1,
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

// Pre-versioning AI games did not schedule a fallback when the human confirmed.
export const resumeAI = mutation({
  args: attemptArgs,
  handler: async (ctx, { gameId, attemptNumber }) => {
    const game = await ctx.db.get(gameId);
    if (!activeAI(game, attemptNumber) || game.rulesVersion !== undefined) return;
    if (playerForUser(game, await getAuthUserId(ctx)) !== 1)
      throw new Error("Not a player in this game");
    const pending = await pendingAction(ctx, game);
    if (pending?.player === 1) await finishLocally(ctx, game, pending.action);
  },
});

export const aiContext = internalQuery({
  args: attemptArgs,
  handler: async (ctx, { gameId, attemptNumber }) => {
    const game = await ctx.db.get(gameId);
    if (!activeAI(game, attemptNumber) || (await pendingAction(ctx, game))?.player !== 1)
      return null;
    // Only public board information and completed attempts may reach the predictor.
    return {
      state: gameState(game),
      turnNumber: game.turnNumber,
      plan: game.aiPlan ?? null,
      history: await recentAttempts(ctx, gameId, attemptNumber),
    };
  },
});

export const executeAIMove = internalAction({
  args: attemptArgs,
  handler: async (ctx, args): Promise<void> => {
    try {
      const input = await ctx.runQuery(internal.games.aiContext, args);
      if (!input) return;
      const { decide } = await import("./ai");
      const decision = await decide(
        input.state,
        input.history,
        input.turnNumber,
        input.plan,
        policy(),
      );
      await ctx.runMutation(internal.games.submitAIAction, { ...args, ...decision });
    } catch {
      await ctx.runMutation(internal.games.fallbackAI, args);
    }
  },
});

export const fallbackAI = internalMutation({
  args: attemptArgs,
  handler: async (ctx, { gameId, attemptNumber }) => {
    const game = await ctx.db.get(gameId);
    if (!activeAI(game, attemptNumber)) return;
    const pending = await pendingAction(ctx, game);
    if (pending?.player === 1) await finishLocally(ctx, game, pending.action);
  },
});

export const submitAIAction = internalMutation({
  args: {
    ...attemptArgs,
    action: actionValidator,
    plan: v.union(v.null(), aiPlanValidator),
    ai: aiMetadata,
  },
  handler: async (ctx, { gameId, attemptNumber, action, plan, ai }) => {
    const game = await ctx.db.get(gameId);
    if (!activeAI(game, attemptNumber)) return;
    const pending = await pendingAction(ctx, game);
    if (pending?.player !== 1) return;
    await finish(ctx, game, pending.action, action, ai);
    if (plan) await ctx.db.patch(gameId, { aiPlan: plan });
  },
});
