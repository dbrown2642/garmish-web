import { generateText, Output } from "ai";
import { z } from "zod/v4";
import { chooseAction, type Attempt, type Policy, type StrategicPlan } from "../lib/ai";
import { TILE_IDS, type GameState } from "../lib/engine";
import { JEV_MODEL, predictHumanActions, stateForModels } from "../lib/jev";
const PLANNER_MODEL = "openai/gpt-6-luna";
type AIPlan = StrategicPlan & { createdTurn: number };
async function maybeReplan(
  state: GameState,
  history: Attempt[],
  turnNumber: number,
  current: AIPlan | null,
): Promise<AIPlan | null> {
  if (process.env.AI_PLANNER_ENABLED !== "1" || !process.env.AI_GATEWAY_API_KEY) return null;
  if (current && turnNumber - current.createdTurn < 4) return current;
  try {
    const { output } = await generateText({
      model: PLANNER_MODEL,
      maxRetries: 0,
      output: Output.object({
        schema: z.object({
          goal: z.enum(["attack", "defend", "reposition"]),
          targetTile: z.enum(TILE_IDS).nullable(),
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
  } catch {
    console.warn("AI planner failed; using local strategy");
    return null;
  }
}

export async function decide(
  state: GameState,
  history: Attempt[],
  turnNumber: number,
  current: AIPlan | null,
  policy: Policy | "jev",
) {
  const [plan, prediction] = await Promise.all([
    maybeReplan(state, history, turnNumber, current),
    policy === "jev"
      ? predictHumanActions(state, history).catch(() => {
          console.warn("Jev unavailable, using local history");
          return null;
        })
      : null,
  ]);
  const local = policy === "jev" ? "adaptive" : policy;
  return {
    action: chooseAction(
      state,
      2,
      history.map((h) => h.p1Action),
      Math.random,
      local,
      prediction?.probabilities,
      plan,
    ),
    plan,
    ai: {
      policy: prediction ? "jev" : local,
      requested: policy,
      model: prediction ? JEV_MODEL : null,
      planner: plan ? PLANNER_MODEL : null,
    },
  };
}
