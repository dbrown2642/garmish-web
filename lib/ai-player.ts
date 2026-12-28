import { experimental_evaluate as evaluate, generateText, Output } from "ai";
import { z } from "zod/v4";
import { buildMoveMatrix, sampleAction, type Policy } from "./ai-policy";
import type { Action, GameState, TileId } from "./engine";
import { actionKey, score } from "./engine";

export type GameHistory = Array<{
  turnNumber: number;
  p1Action: Action;
  p2Action: Action;
  outcome: string;
}>;

export type AIPlan = {
  goal: "attack" | "defend" | "reposition";
  targetTile: TileId | null;
  opponentStyle: "votes" | "tiles" | "mixed";
  createdTurn: number;
};

function stateForModels(state: GameState, history: GameHistory) {
  return {
    role: "Predict Player 1's next simultaneous action in Garmish. Player 1 cannot see Player 2's pending action.",
    rules:
      "Players each vote pawn U/D/L/R or move one own tile one step in 8 directions. Edges wrap on a 5x5 board. Scoring occurs when pawn reaches a tile. Three scored tiles wins. Opposite pawn votes lock out, requiring new moves.",
    pawn: state.pawn,
    score: { 1: score(state, 1), 2: score(state, 2) },
    tiles: state.tiles.map((tile) => ({
      player: tile.player,
      id: tile.id,
      position: tile.position,
      scored: tile.scored,
    })),
    lockouts: state.lockouts,
    recentActions: history.slice(-6).map((attempt) => ({
      human: actionKey(attempt.p1Action),
      opponent: actionKey(attempt.p2Action),
      outcome: attempt.outcome,
    })),
  };
}

async function predictHumanActions(
  state: GameState,
  history: GameHistory,
  actions: Action[],
): Promise<Record<string, number> | undefined> {
  if (!process.env.AI_GATEWAY_API_KEY || actions.length < 2) return undefined;
  const criteria = Object.fromEntries(
    actions.map((action) => [
      actionKey(action),
      action.type === "vote"
        ? `Vote to move the pawn ${action.direction}`
        : `Move Player 1 tile ${action.tileId} ${action.direction}`,
    ]),
  );
  try {
    const result = await evaluate({
      model: "typesafe-ai/jev",
      state: stateForModels(state, history),
      questions: {
        humanMove: {
          type: "choice",
          instructions:
            "Which legal move is Player 1 most likely to submit next? Predict this player's behavior from the current board and their recent actions. Do not choose what Player 2 should do.",
          criteria,
        },
      },
      abortSignal: AbortSignal.timeout(5000),
    });
    return result.answers.humanMove.probabilities;
  } catch (error) {
    console.warn("Jev prediction failed; using a uniform opponent model", error);
    return undefined;
  }
}

function observedHumanActions(history: GameHistory, actions: Action[]): Record<string, number> {
  const legal = new Set(actions.map(actionKey));
  const counts: Record<string, number> = {};
  for (const [index, attempt] of history.slice(-12).entries()) {
    const key = actionKey(attempt.p1Action);
    if (legal.has(key)) counts[key] = (counts[key] ?? 0) + 1 + index / 12;
  }
  return counts;
}

async function maybeReplan(
  state: GameState,
  history: GameHistory,
  turnNumber: number,
  current: AIPlan | null,
): Promise<AIPlan | null> {
  if (process.env.AI_PLANNER_ENABLED !== "1" || !process.env.AI_GATEWAY_API_KEY) return current;
  if (current && turnNumber - current.createdTurn < 4) return current;
  try {
    const { output } = await generateText({
      model: "openai/gpt-6-luna",
      output: Output.object({
        schema: z.object({
          goal: z.enum(["attack", "defend", "reposition"]),
          targetTile: z.enum(["A", "B", "C"]).nullable(),
          opponentStyle: z.enum(["votes", "tiles", "mixed"]),
        }),
      }),
      prompt: `You are an advisor for Player 2 in a simultaneous-move 5x5 board game. Score all three of your tiles by landing the pawn on them. Both sides can vote a cardinal pawn direction or move an unscored tile one step; board edges wrap. You cannot see Player 1's pending action. Suggest only a broad four-turn goal and describe Player 1's observed style. Code chooses and validates the actual move.\n\n${JSON.stringify({ state: stateForModels(state, history), turnNumber })}`,
      timeout: 30000,
    });
    const targetTile = state.tiles.some(
      (tile) => tile.player === 2 && tile.id === output.targetTile && !tile.scored,
    )
      ? output.targetTile
      : null;
    return { ...output, targetTile, createdTurn: turnNumber };
  } catch (error) {
    console.warn("AI planner failed; continuing with existing plan", error);
    return current;
  }
}

export async function generateAIMove(
  state: GameState,
  history: GameHistory = [],
  currentPlan: AIPlan | null = null,
  turnNumber = 0,
): Promise<{ move: Action; plan: AIPlan | null }> {
  const plan = await maybeReplan(state, history, turnNumber, currentPlan);
  const matrix = buildMoveMatrix(state, 2, plan);
  if (!matrix.actions.length) throw new Error("AI has no legal moves");
  const configured = process.env.AI_PLAYER_POLICY;
  const policy: Policy =
    configured === "safe" || configured === "greedy" || configured === "uniform"
      ? configured
      : "adaptive";
  const observed = observedHumanActions(history, matrix.opponentActions);
  const observedTotal = Object.values(observed).reduce((sum, count) => sum + count, 0);
  const jev =
    configured === "jev"
      ? await predictHumanActions(state, history, matrix.opponentActions)
      : undefined;
  const prediction = jev
    ? Object.fromEntries(
        matrix.opponentActions.map((action) => {
          const key = actionKey(action);
          return [
            key,
            0.75 * (jev[key] ?? 0) +
              0.25 *
                (observedTotal
                  ? (observed[key] ?? 0) / observedTotal
                  : 1 / matrix.opponentActions.length),
          ];
        }),
      )
    : observed;
  return { move: sampleAction(matrix, policy, prediction, Math.random, plan), plan };
}
