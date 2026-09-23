import { describe, expect, test } from "vitest";
import { createInitialState, getAvailableActions, resolve, type GameState, type Player } from "./engine";

function randomFromSeed(initial: number): () => number {
  let state = initial >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function assertState(state: GameState): void {
  for (const player of [1, 2] as Player[]) {
    expect(state.scores[player]).toBe(state.tiles.filter((tile) => tile.player === player && tile.scored).length);
    expect(state.scores[player]).toBeGreaterThanOrEqual(0);
    expect(state.scores[player]).toBeLessThanOrEqual(3);
  }
  for (const position of [state.pawn, ...state.tiles.map((tile) => tile.position)]) {
    expect(position.x).toBeGreaterThanOrEqual(0);
    expect(position.x).toBeLessThan(5);
    expect(position.y).toBeGreaterThanOrEqual(0);
    expect(position.y).toBeLessThan(5);
  }
  if (state.winner) expect(state.scores[state.winner]).toBe(3);
}

describe("game engine invariants", () => {
  test("seeded legal-action rollouts preserve scoring and board bounds", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const random = randomFromSeed(seed);
      let state = createInitialState();
      for (let attempt = 0; attempt < 100 && !state.winner; attempt++) {
        const turnState = { gameState: state, phase: "p1-action" as const, p1PendingAction: null };
        const p1 = getAvailableActions(turnState, 1);
        const p2 = getAvailableActions(turnState, 2);
        expect(p1.length).toBeGreaterThan(0);
        expect(p2.length).toBeGreaterThan(0);
        const result = resolve(state, p1[Math.floor(random() * p1.length)], p2[Math.floor(random() * p2.length)]);
        if (result.lockout) {
          expect(result.newState.pawn).toEqual(state.pawn);
          expect(result.newState.scores).toEqual(state.scores);
        }
        state = result.newState;
        assertState(state);
      }
    }
  });
});
