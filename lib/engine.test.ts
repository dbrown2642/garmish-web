import { describe, expect, test } from "vitest";
import {
  createInitialState,
  isLegal,
  legalActions,
  resolve,
  score,
  winner,
  type CardinalDirection,
  type GameState,
} from "./engine";

function randomFromSeed(initial: number): () => number {
  let state = initial >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function assertState(state: GameState): void {
  expect(new Set(state.tiles.map((t) => JSON.stringify(t.position))).size).toBe(6);
  for (const position of [state.pawn, ...state.tiles.map((tile) => tile.position)]) {
    expect(position.x).toBeGreaterThanOrEqual(0);
    expect(position.x).toBeLessThan(5);
    expect(position.y).toBeGreaterThanOrEqual(0);
    expect(position.y).toBeLessThan(5);
  }
  const won = winner(state);
  if (won) expect(score(state, won)).toBe(3);
}

describe("game engine invariants", () => {
  test("seeded legal-action rollouts preserve scoring and board bounds", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const random = randomFromSeed(seed);
      let state = createInitialState();
      for (let attempt = 0; attempt < 100 && !winner(state); attempt++) {
        const p1 = legalActions(state, 1);
        const p2 = legalActions(state, 2);
        expect(p1.length).toBeGreaterThan(0);
        expect(p2.length).toBeGreaterThan(0);
        const result = resolve(
          state,
          p1[Math.floor(random() * p1.length)],
          p2[Math.floor(random() * p2.length)],
        );
        if (result.lockout) {
          expect(result.newState.pawn).toEqual(state.pawn);
          expect(result.newState.tiles).toEqual(state.tiles);
        }
        state = result.newState;
        assertState(state);
      }
    }
  });
});

const vote = (direction: CardinalDirection) => ({ type: "vote", direction }) as const;

test("all vote pairs wrap at the top left and opposite votes lock out", () => {
  const state = createInitialState();
  state.pawn = { x: 0, y: 0 };
  const directions = ["U", "D", "L", "R"] as const;
  const expected = [
    ["03", "00", "44", "14"],
    ["00", "02", "41", "11"],
    ["44", "41", "30", "00"],
    ["14", "11", "00", "20"],
  ];
  directions.forEach((a, i) =>
    directions.forEach((b, j) => {
      const { newState, lockout } = resolve(state, vote(a), vote(b));
      expect(String(newState.pawn.x) + newState.pawn.y).toBe(expected[i][j]);
      expect(lockout).toBe(expected[i][j] === "00");
    }),
  );
});

test("a combined vote into a dead cell locks both directions", () => {
  const state = createInitialState();
  state.tiles[0] = { ...state.tiles[0], position: { x: 3, y: 1 }, scored: true };
  const { newState } = resolve(state, vote("U"), vote("R"));
  expect(newState.pawn).toEqual(state.pawn);
  expect(legalActions(newState, 1)).not.toContainEqual(vote("U"));
  expect(legalActions(newState, 2)).not.toContainEqual(vote("R"));
  expect(state.blocked).toEqual([]);
});

test("a tile and pawn arriving together score after movement", () => {
  const state = createInitialState();
  const { newState } = resolve(
    state,
    { type: "moveTile", tileId: "A", direction: "DR" },
    vote("L"),
  );
  expect(score(newState, 1)).toBe(1);
  expect(legalActions(newState, 1).some((a) => a.type === "moveTile" && a.tileId === "A")).toBe(
    false,
  );
  expect(state).toEqual(createInitialState());
});

test("exhausting one player's actions clears the stacked lockouts for both", () => {
  let state = createInitialState();
  const sequence =
    "CUR/D AUR/CUL AUL/CL U/AUR BL/ADR BUL/U BD/AUR AUR/D L/R R/L AU/BUR AUL/BU ADL/BD ADR/CR";
  for (const pair of sequence.split(" ")) {
    const [x, y] = pair.split("/");
    const move = (player: 1 | 2, key: string) =>
      legalActions(state, player).find(
        (a) => (a.type === "vote" ? "" : a.tileId) + a.direction === key,
      )!;
    state = resolve(state, move(1, x), move(2, y)).newState;
  }
  expect(state.blocked).toEqual([]);
  expect([score(state, 1), score(state, 2)]).toEqual([2, 1]);
  expect(legalActions(state, 1).length).toBeGreaterThan(0);
  expect(legalActions(state, 2).length).toBeGreaterThan(0);
});

test("tile collisions block only the chosen moves until a clean attempt", () => {
  const state = createInitialState();
  const a = { type: "moveTile", tileId: "A", direction: "D" } as const;
  const b = { type: "moveTile", tileId: "B", direction: "U" } as const;
  const { newState, lockout } = resolve(state, a, b);
  expect(lockout).toBe(true);
  expect(newState.tiles).toEqual(state.tiles);
  expect(legalActions(newState, 1)).not.toContainEqual(a);
  expect(legalActions(newState, 2)).not.toContainEqual(b);
  expect(legalActions(newState, 1)).toContainEqual({ ...a, tileId: "B" });
  const retry = resolve(newState, vote("U"), vote("U")).newState;
  expect(retry.blocked).toEqual([]);
  expect(legalActions(retry, 1)).toContainEqual(a);
});

test("the third score ends play for both players", () => {
  const state = createInitialState();
  state.tiles[0] = { ...state.tiles[0], scored: true };
  state.tiles[1] = { ...state.tiles[1], scored: true };
  state.tiles[2] = { ...state.tiles[2], position: { x: 2, y: 0 } };
  const { newState } = resolve(state, vote("U"), vote("U"));
  expect(winner(newState)).toBe(1);
  expect(legalActions(newState, 1)).toEqual([]);
  expect(legalActions(newState, 2)).toEqual([]);
});

test("checked resolution rejects occupied destinations and locked votes", () => {
  const state = createInitialState();
  const illegal = { type: "moveTile", tileId: "A", direction: "L" } as const;
  expect(isLegal(state, 1, illegal)).toBe(false);
  expect(() => resolve(state, illegal, vote("U"))).toThrow("Invalid action");
  const locked = resolve(state, vote("U"), vote("D")).newState;
  expect(() => resolve(locked, vote("U"), vote("L"))).toThrow("Invalid action");
});

test("swapping player ownership and actions preserves the board", () => {
  const state = createInitialState();
  const swap = (s: GameState) => ({
    ...s,
    tiles: s.tiles.map((t) => ({ ...t, player: t.player === 1 ? (2 as const) : (1 as const) })),
    blocked: s.blocked
      .map((b) => ({ ...b, player: b.player === 1 ? (2 as const) : (1 as const) }))
      .reverse(),
  });
  const mirror = swap(state);
  for (const a of legalActions(state, 1))
    for (const b of legalActions(state, 2)) {
      expect(resolve(mirror, b, a).newState).toEqual(swap(resolve(state, a, b).newState));
    }
  expect(state).toEqual(createInitialState());
});
