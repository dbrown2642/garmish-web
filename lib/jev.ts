import { experimental_evaluate as evaluate } from "ai";
import type { Attempt } from "./ai";
import { actionKey, legalActions, score, type GameState } from "./engine";

export const JEV_MODEL = "typesafe-ai/jev";

export function stateForModels(state: GameState, history: Attempt[]) {
  return {
    role: "Predict Player 1's next simultaneous action in Garmish. Player 1 cannot see Player 2's pending action.",
    rules:
      "Players each vote pawn U/D/L/R or move one own tile one step in 8 directions. Edges wrap on a 5x5 board. Scoring occurs when pawn reaches a tile. Three scored tiles wins. Opposite pawn votes lock out, requiring new moves.",
    pawn: state.pawn,
    score: { 1: score(state, 1), 2: score(state, 2) },
    tiles: state.tiles,
    lockouts: state.lockouts,
    recentActions: history.slice(-6).map((attempt) => ({
      human: actionKey(attempt.p1Action),
      opponent: actionKey(attempt.p2Action),
      outcome: attempt.outcome,
    })),
  };
}

export async function predictHumanActions(state: GameState, history: Attempt[]) {
  const actions = legalActions(state, 1);
  const criteria = Object.fromEntries(
    actions.map((action) => [
      actionKey(action),
      action.type === "vote"
        ? `Vote to move the pawn ${action.direction}`
        : `Move Player 1 tile ${action.tileId} ${action.direction}`,
    ]),
  );

  const start = Date.now();
  const result = await evaluate({
    model: JEV_MODEL,
    maxRetries: 0,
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

  const { probabilities } = result.answers.humanMove;
  if (!probabilities) throw new Error("Jev returned no probability distribution");
  const cost = result.providerMetadata?.gateway?.cost;
  return {
    probabilities,
    latencyMs: Date.now() - start,
    costUsd: cost != null && Number.isFinite(Number(cost)) ? Number(cost) : null,
  };
}
