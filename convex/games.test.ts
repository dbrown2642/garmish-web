/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { recentAttempts } from "./games";
import schema from "./schema";

import { createInitialState, legalActions, resolve, RULES_VERSION, winner } from "../lib/engine";
const evaluate = vi.hoisted(() => vi.fn());
const generateText = vi.hoisted(() => vi.fn());
vi.mock("ai", () => ({
  experimental_evaluate: evaluate,
  generateText,
  Output: { object: vi.fn() },
}));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const modules = import.meta.glob("./**/!(*.*.*)*.*s");

function makeTest() {
  return convexTest(schema, modules);
}

async function player(t: ReturnType<typeof makeTest>) {
  const userId = await t.run((ctx) => ctx.db.insert("users", { isAnonymous: true }));
  return t.withIdentity({ subject: `${userId}|test-session` });
}

describe("game seats and actions", () => {
  test("only an authenticated player can create or act in a game", async () => {
    const t = makeTest();
    await expect(t.mutation(api.games.createGame, { mode: "pvp" })).rejects.toThrow("Sign in");
    const host = await player(t);
    const stranger = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
    await expect(
      stranger.mutation(api.games.submitAction, {
        gameId,
        attemptNumber: 0,
        action: { type: "vote", direction: "U" },
      }),
    ).rejects.toThrow("Game is not active");
    await stranger.mutation(api.games.joinGame, { gameId });
    const third = await player(t);
    await expect(
      third.mutation(api.games.submitAction, {
        gameId,
        attemptNumber: 0,
        action: { type: "vote", direction: "U" },
      }),
    ).rejects.toThrow("Not a player");
    expect(await t.query(api.games.getGame, { gameId })).not.toHaveProperty("player1UserId");
    expect(await t.query(api.games.getGame, { gameId })).not.toHaveProperty("player1SessionId");
  });

  test("joining is idempotent and a third visitor cannot take the seat", async () => {
    const t = makeTest();
    const host = await player(t);
    const guest = await player(t);
    const third = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
    expect(await guest.mutation(api.games.joinGame, { gameId })).toBe(2);
    expect(await guest.mutation(api.games.joinGame, { gameId })).toBe(2);
    expect(await host.mutation(api.games.joinGame, { gameId })).toBe(1);
    await expect(third.mutation(api.games.joinGame, { gameId })).rejects.toThrow("Game is full");
    expect((await t.query(api.games.getGame, { gameId }))?.status).toBe("active");
  });

  test("AI seat is internal and cannot be claimed by another user", async () => {
    const t = makeTest();
    const host = await player(t);
    const guest = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "ai" });
    await expect(guest.mutation(api.games.joinGame, { gameId })).rejects.toThrow("against the AI");
    await expect(
      guest.mutation(api.games.submitAction, {
        gameId,
        attemptNumber: 0,
        action: { type: "vote", direction: "U" },
      }),
    ).rejects.toThrow("Not a player");
  });

  test("a local AI resolves in the submission transaction and replays from history", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", undefined);
    vi.stubEnv("AI_PLAYER_POLICY", "jev");
    const t = makeTest(),
      host = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "ai" });
    let state = createInitialState();
    for (let attemptNumber = 0; attemptNumber < 4 && !winner(state); attemptNumber++) {
      const action = legalActions(state, 1)[0];
      await host.mutation(api.games.submitAction, { gameId, attemptNumber, action });
      const view = await host.query(api.games.getGame, { gameId });
      expect(view?.attemptNumber).toBe(attemptNumber + 1);
      const row = await t.run((ctx) => ctx.db.query("attempts").order("desc").first());
      if (!row) throw Error("missing attempt");
      expect(row).toMatchObject({
        gameId,
        attemptNumber,
        rulesVersion: RULES_VERSION,
        ai: { requested: "jev", policy: "adaptive", model: null },
      });
      state = resolve(state, row.p1Action, row.p2Action).newState;
      expect(view).toMatchObject(state);
    }
    expect(evaluate).not.toHaveBeenCalled();
  });

  test.each([true, false])(
    "scheduled Jev call, success=%s, commits once without seeing the pending move",
    async (success) => {
      vi.useFakeTimers();
      vi.stubEnv("AI_PLAYER_POLICY", "jev");
      vi.stubEnv("AI_PLANNER_ENABLED", "0");
      vi.stubEnv("AI_GATEWAY_API_KEY", "test");
      if (success)
        evaluate.mockResolvedValue({ answers: { humanMove: { probabilities: { "vote:L": 1 } } } });
      else evaluate.mockRejectedValue(Error("unavailable"));
      const t = makeTest(),
        host = await player(t);
      const gameId = await host.mutation(api.games.createGame, { mode: "ai" });
      const args = { gameId, attemptNumber: 0 };
      await host.mutation(api.games.submitAction, {
        ...args,
        action: { type: "vote", direction: "U" },
      });
      const context = await t.query(internal.games.aiContext, args);
      expect(context).toEqual({
        state: createInitialState(),
        turnNumber: 0,
        history: [],
        plan: null,
      });
      vi.advanceTimersByTime(0);
      await t.finishInProgressScheduledFunctions();
      expect(evaluate).toHaveBeenCalledTimes(1);
      expect(evaluate.mock.calls[0][0].state.recentActions).toEqual([]);
      expect((await host.query(api.games.getGame, { gameId }))?.attemptNumber).toBe(1);
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      const rows = await t.run((ctx) => ctx.db.query("attempts").collect());
      expect(rows).toHaveLength(1);
      expect(rows[0].ai).toMatchObject({
        requested: "jev",
        policy: success ? "jev" : "adaptive",
        model: success ? "typesafe-ai/jev" : null,
      });
    },
  );

  test("the fallback wins once if the model job stalls", async () => {
    vi.useFakeTimers();
    vi.stubEnv("AI_PLAYER_POLICY", "jev");
    vi.stubEnv("AI_GATEWAY_API_KEY", "test");
    const t = makeTest(),
      host = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "ai" });
    const args = { gameId, attemptNumber: 0 };
    await host.mutation(api.games.submitAction, {
      ...args,
      action: { type: "vote", direction: "U" },
    });
    let release: () => void = () => {};
    const stalled = new Promise<void>((resolve) => {
      release = resolve;
    });
    evaluate.mockImplementation(async () => {
      await stalled;
      return { answers: { humanMove: { probabilities: { "vote:U": 1 } } } };
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(evaluate).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(8000);
    const rows = await t.run((ctx) => ctx.db.query("attempts").collect());
    release();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(rows).toMatchObject([{ ai: { policy: "adaptive", requested: "jev" } }]);
    expect(await t.run((ctx) => ctx.db.query("attempts").collect())).toEqual(rows);
  });

  test("a repeated confirmation cannot play the next attempt", async () => {
    const t = makeTest();
    const host = await player(t);
    const guest = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
    await guest.mutation(api.games.joinGame, { gameId });
    const move = { gameId, attemptNumber: 0, action: { type: "vote", direction: "U" } } as const;
    await host.mutation(api.games.submitAction, move);
    await guest.mutation(api.games.submitAction, move);
    await expect(guest.mutation(api.games.submitAction, move)).rejects.toThrow("Stale attempt");
    expect((await guest.query(api.games.getGame, { gameId }))?.submitted).toBe(false);
  });

  test("lockouts retain the turn number and accumulate across attempts", async () => {
    const t = makeTest();
    const host = await player(t);
    const guest = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
    await guest.mutation(api.games.joinGame, { gameId });
    await host.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 0,
      action: { type: "vote", direction: "U" },
    });
    await guest.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 0,
      action: { type: "vote", direction: "D" },
    });
    let game = await t.query(api.games.getGame, { gameId });
    expect(game?.turnNumber).toBe(0);
    expect(game?.attemptNumber).toBe(1);
    expect(game?.blocked.filter((b) => b.player === 1).map((b) => b.action.direction)).toEqual([
      "U",
    ]);
    await host.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 1,
      action: { type: "vote", direction: "L" },
    });
    await guest.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 1,
      action: { type: "vote", direction: "R" },
    });
    game = await t.query(api.games.getGame, { gameId });
    expect(game?.turnNumber).toBe(0);
    expect(game?.attemptNumber).toBe(2);
    expect(game?.blocked.filter((b) => b.player === 1).map((b) => b.action.direction)).toEqual([
      "U",
      "L",
    ]);
    await host.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 2,
      action: { type: "vote", direction: "D" },
    });
    await guest.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 2,
      action: { type: "vote", direction: "L" },
    });
    game = await t.query(api.games.getGame, { gameId });
    expect(game?.turnNumber).toBe(1);
    expect(game?.attemptNumber).toBe(3);
    expect(game?.blocked).toEqual([]);
    const history = await t.run((ctx) => recentAttempts(ctx, gameId, 3));
    expect(history.map((attempt) => attempt.outcome)).toEqual([
      "LOCKOUT",
      "LOCKOUT",
      expect.any(String),
    ]);
  });

  test("history includes only the last twelve completed attempts in player order", async () => {
    const t = makeTest(),
      host = await player(t),
      guest = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
    await guest.mutation(api.games.joinGame, { gameId });
    for (let attemptNumber = 0; attemptNumber < 13; attemptNumber++) {
      const direction = attemptNumber % 2 === 0 ? "U" : "D";
      const move = { gameId, attemptNumber, action: { type: "vote", direction } } as const;
      await guest.mutation(api.games.submitAction, {
        ...move,
        action: { type: "vote", direction: attemptNumber % 2 === 0 ? "R" : "L" },
      });
      await host.mutation(api.games.submitAction, move);
    }
    await guest.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 13,
      action: { type: "vote", direction: "R" },
    });
    const view = await host.query(api.games.getGame, { gameId });
    expect(view).toMatchObject({ player: 1, submitted: false });
    expect(view).not.toHaveProperty("pending");
    expect(view).not.toHaveProperty("action");
    expect(await t.run((ctx) => ctx.db.query("attempts").collect())).toHaveLength(13);
    const history = await t.run((ctx) => recentAttempts(ctx, gameId, 13));
    expect(history).toHaveLength(12);
    expect(history[0].p1Action.direction).toBe("D");
    expect(history[11].p2Action.direction).toBe("R");
  });

  test("legacy moves and an in-flight choice survive the switch to paired attempts", async () => {
    const t = makeTest(),
      host = await player(t),
      guest = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
    await guest.mutation(api.games.joinGame, { gameId });
    const up = { type: "vote", direction: "U" } as const;
    const right = { type: "vote", direction: "R" } as const;
    const state = resolve(createInitialState(), up, right).newState;
    await t.run(async (ctx) => {
      await ctx.db.patch(gameId, {
        ...state,
        rulesVersion: undefined,
        attemptNumber: 1,
        turnNumber: 1,
      });
      await ctx.db.insert("actions", {
        gameId,
        turnNumber: 0,
        attemptNumber: 0,
        player: 2,
        action: right,
      });
      await ctx.db.insert("actions", {
        gameId,
        turnNumber: 0,
        attemptNumber: 0,
        player: 1,
        action: up,
      });
      await ctx.db.insert("actions", {
        gameId,
        turnNumber: 1,
        attemptNumber: 1,
        player: 2,
        action: up,
      });
    });
    await host.mutation(api.games.submitAction, { gameId, attemptNumber: 1, action: right });
    const history = await t.run((ctx) => recentAttempts(ctx, gameId, 2));
    expect(history).toMatchObject([
      { p1Action: up, p2Action: right },
      { p1Action: right, p2Action: up },
    ]);
    expect(await t.run((ctx) => ctx.db.query("actions").collect())).toHaveLength(3);
  });

  test("unknown and retired links have explicit read states", async () => {
    const t = makeTest();
    expect(await t.query(api.games.getGame, { gameId: "bad-link" })).toBeNull();
    const legacyId = await t.run((ctx) => {
      return ctx.db.insert("games", {
        mode: "pvp",
        player1SessionId: "old-secret",
        player2SessionId: null,
        pawn: { x: 2, y: 2 },
        tiles: [],
        scores: { 1: 0, 2: 0 },
        winner: null,
        lockouts: null,
        turnNumber: 0,
        status: "waiting_for_p2",
      });
    });
    expect((await t.query(api.games.getGame, { gameId: legacyId }))?.status).toBe("retired");
    const visitor = await player(t);
    await expect(
      visitor.mutation(api.games.joinGame, { gameId: legacyId as Id<"games"> }),
    ).rejects.toThrow("old game");
  });
});

test("the planner is independent from Jev and disabled plans are discarded", async () => {
  vi.useFakeTimers();
  vi.stubEnv("AI_GATEWAY_API_KEY", "test");
  vi.stubEnv("AI_PLANNER_ENABLED", "1");
  vi.stubEnv("AI_PLAYER_POLICY", "adaptive");
  generateText.mockResolvedValue({
    output: { goal: "attack", targetTile: "A", opponentStyle: "mixed" },
  });
  const t = makeTest(),
    host = await player(t);
  const gameId = await host.mutation(api.games.createGame, { mode: "ai" });
  await host.mutation(api.games.submitAction, {
    gameId,
    attemptNumber: 0,
    action: { type: "vote", direction: "L" },
  });
  vi.advanceTimersByTime(0);
  await t.finishInProgressScheduledFunctions();
  const game = await t.run((ctx) => ctx.db.get(gameId));
  expect(game?.aiPlan?.goal).toBe("attack");
  expect(evaluate).not.toHaveBeenCalled();
  vi.stubEnv("AI_PLANNER_ENABLED", "0");
  if (!game) throw Error("missing game");
  await host.mutation(api.games.submitAction, {
    gameId,
    attemptNumber: 1,
    action: legalActions({ ...game, blocked: game.blocked ?? [] }, 1)[0],
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await t.run((ctx) => ctx.db.get(gameId)))?.aiPlan).toBeUndefined();
  expect(generateText).toHaveBeenCalledTimes(1);
});

test("simultaneous submissions produce a single completed pair", async () => {
  const t = makeTest(),
    host = await player(t),
    guest = await player(t);
  const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
  await guest.mutation(api.games.joinGame, { gameId });
  const args = { gameId, attemptNumber: 0 };
  const p1Action = { type: "vote", direction: "R" } as const;
  const p2Action = { type: "vote", direction: "D" } as const;
  await Promise.all([
    host.mutation(api.games.submitAction, { ...args, action: p1Action }),
    guest.mutation(api.games.submitAction, { ...args, action: p2Action }),
  ]);
  const rows = await t.run((ctx) => ctx.db.query("attempts").collect());
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ ...args, p1Action, p2Action });
});

test("a second tab cannot replace a confirmed move", async () => {
  const t = makeTest(),
    host = await player(t),
    guest = await player(t);
  const gameId = await host.mutation(api.games.createGame, { mode: "pvp" });
  await guest.mutation(api.games.joinGame, { gameId });
  const args = { gameId, attemptNumber: 0 };
  const first = { type: "vote", direction: "U" } as const;
  await host.mutation(api.games.submitAction, { ...args, action: first });
  await host.mutation(api.games.submitAction, {
    ...args,
    action: { type: "vote", direction: "R" },
  });
  await guest.mutation(api.games.submitAction, { ...args, action: first });
  expect((await host.query(api.games.getGame, { gameId }))?.pawn).toEqual({ x: 2, y: 0 });
});

test("only the host can resume a stranded legacy AI move, once", async () => {
  const t = makeTest(),
    host = await player(t),
    guest = await player(t);
  const gameId = await host.mutation(api.games.createGame, { mode: "ai" });
  const args = { gameId, attemptNumber: 1 };
  const action = { type: "vote", direction: "R" } as const;
  await t.run(async (ctx) => {
    await ctx.db.patch(gameId, {
      rulesVersion: undefined,
      attemptNumber: 1,
      blocked: undefined,
      lockouts: {
        1: { pawn: ["U"], tiles: { A: [], B: [], C: [] } },
        2: { pawn: ["D"], tiles: { A: [], B: [], C: [] } },
      },
    });
    await ctx.db.insert("actions", { ...args, turnNumber: 0, player: 1, action });
  });
  const view = await host.query(api.games.getGame, { gameId });
  expect(view?.needsRecovery).toBe(true);
  expect(view?.blocked).toHaveLength(2);
  await expect(guest.mutation(api.games.resumeAI, args)).rejects.toThrow("Not a player");
  await host.mutation(api.games.resumeAI, args);
  await host.mutation(api.games.resumeAI, args);
  expect(await t.run((ctx) => ctx.db.query("attempts").collect())).toMatchObject([
    { p1Action: action, attemptNumber: 1 },
  ]);
});
