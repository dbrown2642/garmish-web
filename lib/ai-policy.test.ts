import { describe, expect, test } from "vitest";
import {
  buildMoveMatrix,
  chooseDistribution,
  evaluateState,
  normalizePrediction,
  observedActions,
  sampleAction,
  type MoveMatrix,
} from "./ai-policy";
import { createInitialState, legalActions, resolve, winner } from "./engine";

describe("AI decision policy", () => {
  test("only samples legal moves from the current board", () => {
    const state = createInitialState();
    const matrix = buildMoveMatrix(state, 2);
    const legal = legalActions(state, 2);
    expect(matrix.actions).toEqual(legal);
    for (const random of [0, 0.1, 0.5, 0.99]) {
      expect(legal).toContainEqual(sampleAction(matrix, "safe", undefined, () => random));
    }
  });

  test("prediction probabilities stay normalized and retain a broad prior", () => {
    const actions = [
      { type: "vote" as const, direction: "U" as const },
      { type: "vote" as const, direction: "D" as const },
    ];
    const values = normalizePrediction(actions, { "vote:U": 1 });
    expect(values.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1);
    expect(values[1]).toBeGreaterThan(0);
  });

  test("a human prediction cannot give away a large worst-case loss", () => {
    const matrix: MoveMatrix = {
      actions: [
        { type: "vote", direction: "U" },
        { type: "vote", direction: "D" },
      ],
      opponentActions: [
        { type: "vote", direction: "U" },
        { type: "vote", direction: "D" },
      ],
      payoffs: [
        [100, -100],
        [-100, 100],
      ],
    };
    const safe = chooseDistribution(matrix, "safe");
    const adaptive = chooseDistribution(matrix, "adaptive", { "vote:U": 1 });
    const worst = (distribution: number[]) =>
      Math.min(
        distribution[0] * 100 - distribution[1] * 100,
        distribution[1] * 100 - distribution[0] * 100,
      );
    expect(worst(adaptive)).toBeGreaterThanOrEqual(worst(safe) - 24.001);
  });

  test("matrix values an immediate win above a non-winning move", () => {
    const state = createInitialState();

    state.tiles.find((tile) => tile.player === 2 && tile.id === "A")!.scored = true;
    state.tiles.find((tile) => tile.player === 2 && tile.id === "B")!.scored = true;
    state.tiles.find((tile) => tile.player === 2 && tile.id === "C")!.position = { x: 2, y: 1 };
    const matrix = buildMoveMatrix(state, 2);
    const opponentIndex = matrix.opponentActions.findIndex(
      (action) => action.type === "moveTile" && action.tileId === "A" && action.direction === "U",
    );
    const winIndex = matrix.actions.findIndex(
      (action) => action.type === "vote" && action.direction === "U",
    );
    const missIndex = matrix.actions.findIndex(
      (action) => action.type === "vote" && action.direction === "D",
    );
    expect(
      winner(
        resolve(state, matrix.opponentActions[opponentIndex], matrix.actions[winIndex]).newState,
      ),
    ).toBe(2);
    expect(matrix.payoffs[winIndex][opponentIndex]).toBeGreaterThan(
      matrix.payoffs[missIndex][opponentIndex],
    );
    expect(
      evaluateState(
        resolve(state, matrix.opponentActions[opponentIndex], matrix.actions[winIndex]).newState,
        2,
      ),
    ).toBe(10000);
  });
});

test("observations ignore old and illegal moves and weight recent moves more", () => {
  const [up, down, left, right] = legalActions(createInitialState(), 1);
  const counts = observedActions([left, up, ...Array(10).fill(right), down], [up, down, left]);
  expect(counts).toEqual({ "vote:U": 1, "vote:D": 1 + 11 / 12 });
});
