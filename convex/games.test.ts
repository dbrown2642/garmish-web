/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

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

  test("AI actions use the current attempt after a lockout", async () => {
    const t = makeTest();
    const host = await player(t);
    const gameId = await host.mutation(api.games.createGame, { mode: "ai" });
    await host.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 0,
      action: { type: "vote", direction: "U" },
    });
    await t.mutation(internal.games.submitAIAction, {
      gameId,
      attemptNumber: 0,
      action: { type: "vote", direction: "D" },
    });
    expect((await t.query(api.games.getGame, { gameId }))?.attemptNumber).toBe(1);
    expect((await t.query(api.games.getGame, { gameId }))?.turnNumber).toBe(0);
    await t.mutation(internal.games.submitAIAction, {
      gameId,
      attemptNumber: 0,
      action: { type: "vote", direction: "D" },
    });
    expect((await host.query(api.games.getGame, { gameId }))?.opponentSubmitted).toBe(false);
    await host.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 1,
      action: { type: "vote", direction: "L" },
    });
    await t.mutation(internal.games.submitAIAction, {
      gameId,
      attemptNumber: 1,
      action: { type: "vote", direction: "U" },
    });
    expect((await t.query(api.games.getGame, { gameId }))?.turnNumber).toBe(1);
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
    expect(game?.lockouts?.[1].pawn).toEqual(["U"]);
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
    expect(game?.lockouts?.[1].pawn).toEqual(["U", "L"]);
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
    expect(game?.lockouts).toBeNull();
    const history = await t.query(internal.games.getGameHistory, { gameId, attemptNumber: 3 });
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
      await guest.mutation(api.games.submitAction, move);
      await host.mutation(api.games.submitAction, move);
    }
    await guest.mutation(api.games.submitAction, {
      gameId,
      attemptNumber: 13,
      action: { type: "vote", direction: "R" },
    });
    const view = await host.query(api.games.getGame, { gameId });
    expect(view).toMatchObject({ player: 1, submitted: false, opponentSubmitted: true });
    expect(view).not.toHaveProperty("action");
    const history = await t.query(internal.games.getGameHistory, { gameId, attemptNumber: 13 });
    expect(history).toHaveLength(12);
    expect(history[0].p1Action.direction).toBe("D");
    expect(history[11].p2Action.direction).toBe("U");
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
