import {
  getAvailableActions,
  resolve,
  type Action,
  type GameState,
  type Player,
  type TurnState,
} from "./engine";

export type Policy = "uniform" | "greedy" | "safe" | "adaptive";
export type StrategicPlan = {
  goal: "attack" | "defend" | "reposition";
  targetTile: "A" | "B" | "C" | null;
  opponentStyle: "votes" | "tiles" | "mixed";
};
export type MoveMatrix = {
  actions: Action[];
  opponentActions: Action[];
  payoffs: number[][];
};

const OPPONENT_MIX = 0.25;
const SAFETY_ALLOWANCE = 24;

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return Math.min(dx, 5 - dx) + Math.min(dy, 5 - dy);
}

export function evaluateState(state: GameState, player: Player): number {
  const opponent = player === 1 ? 2 : 1;
  if (state.winner === player) return 10000;
  if (state.winner === opponent) return -10000;
  let value = 300 * (state.scores[player] - state.scores[opponent]);
  for (const tile of state.tiles) {
    if (tile.scored) continue;
    const proximity = 4 - distance(tile.position, state.pawn);
    value += (tile.player === player ? 1 : -1) * 9 * proximity;
  }
  const turnState: TurnState = { gameState: state, phase: "p1-action", p1PendingAction: null };
  value += 0.5 * (
    getAvailableActions(turnState, player).length -
    getAvailableActions(turnState, opponent).length
  );
  const lockouts = state.lockouts;
  if (lockouts) {
    const count = (seat: Player) =>
      lockouts[seat].pawn.length + Object.values(lockouts[seat].tiles).flat().length;
    value += 3 * (count(opponent) - count(player));
  }
  return value;
}

export function buildMoveMatrix(
  state: GameState,
  player: Player,
  plan?: StrategicPlan | null,
): MoveMatrix {
  const turnState: TurnState = { gameState: state, phase: "p1-action", p1PendingAction: null };
  const opponent: Player = player === 1 ? 2 : 1;
  const actions = getAvailableActions(turnState, player);
  const opponentActions = getAvailableActions(turnState, opponent);
  const payoffs = actions.map((action) => opponentActions.map((reply) => {
    const result = player === 1 ? resolve(state, action, reply) : resolve(state, reply, action);
    // A lockout changes the available moves but does not advance the board turn.
    let value = evaluateState(result.newState, player) - (result.lockout ? 2 : 0);
    if (plan?.targetTile && plan.goal !== "defend") {
      const target = result.newState.tiles.find((tile) =>
        tile.player === player && tile.id === plan.targetTile && !tile.scored,
      );
      if (target) value += 4 * (4 - distance(target.position, result.newState.pawn));
    }
    return value;
  }));
  return { actions, opponentActions, payoffs };
}

export function actionKey(action: Action): string {
  return action.type === "vote"
    ? `vote:${action.direction}`
    : `tile:${action.tileId}:${action.direction}`;
}

export function normalizePrediction(
  actions: Action[],
  raw?: Record<string, number>,
  style: StrategicPlan["opponentStyle"] = "mixed",
): number[] {
  if (actions.length === 0) return [];
  const weights = actions.map((action) => {
    const value = raw?.[actionKey(action)] ?? 0;
    return Number.isFinite(value) && value > 0 ? value : 0;
  });
  const total = weights.reduce((sum, value) => sum + value, 0);
  const prior = actions.map((action) =>
    style === "mixed" ? 1 : (action.type === "vote") === (style === "votes") ? 2 : 1,
  );
  const priorTotal = prior.reduce((sum, value) => sum + value, 0);
  if (total === 0) return prior.map((value) => value / priorTotal);
  return weights.map((value, i) =>
    (1 - OPPONENT_MIX) * value / total + OPPONENT_MIX * prior[i] / priorTotal,
  );
}

function softmax(logits: number[]): number[] {
  const high = Math.max(...logits);
  const values = logits.map((value) => Math.exp(value - high));
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => value / total);
}

/** Approximate a mixed strategy for the one-step zero-sum matrix game. */
export function safeStrategy(matrix: MoveMatrix): number[] {
  const rows = matrix.actions.length;
  const columns = matrix.opponentActions.length;
  if (!rows || !columns) return [];
  const flat = matrix.payoffs.flat();
  const scale = Math.max(1, Math.max(...flat) - Math.min(...flat));
  const rowLogits = Array(rows).fill(0) as number[];
  const colLogits = Array(columns).fill(0) as number[];
  const average = Array(rows).fill(0) as number[];
  for (let step = 0; step < 400; step++) {
    const row = softmax(rowLogits);
    const col = softmax(colLogits);
    for (let i = 0; i < rows; i++) average[i] += row[i] / 400;
    const rowValues = matrix.payoffs.map((payoffs) =>
      payoffs.reduce((sum, payoff, j) => sum + payoff * col[j], 0),
    );
    const colValues = col.map((_, j) =>
      row.reduce((sum, probability, i) => sum + probability * matrix.payoffs[i][j], 0),
    );
    for (let i = 0; i < rows; i++) rowLogits[i] += 0.12 * rowValues[i] / scale;
    for (let j = 0; j < columns; j++) colLogits[j] -= 0.12 * colValues[j] / scale;
  }
  return average;
}

function worstPayoff(matrix: MoveMatrix, strategy: number[]): number {
  return Math.min(...matrix.opponentActions.map((_, j) =>
    strategy.reduce((sum, probability, i) => sum + probability * matrix.payoffs[i][j], 0),
  ));
}

export function chooseDistribution(
  matrix: MoveMatrix,
  policy: Policy,
  prediction?: Record<string, number>,
  plan?: StrategicPlan | null,
): number[] {
  const rows = matrix.actions.length;
  if (!rows) return [];
  if (policy === "uniform") return matrix.actions.map(() => 1 / rows);
  if (!matrix.opponentActions.length) return matrix.actions.map(() => 1 / rows);
  const predicted = normalizePrediction(matrix.opponentActions, prediction, plan?.opponentStyle);
  const expected = matrix.payoffs.map((row) =>
    row.reduce((sum, payoff, j) => sum + payoff * predicted[j], 0),
  );
  const best = expected.indexOf(Math.max(...expected));
  const pure = matrix.actions.map((_, i) => Number(i === best));
  if (policy === "greedy") return pure;
  const safe = safeStrategy(matrix);
  if (policy === "safe") return safe;
  const allowance = plan?.goal === "defend" ? 0 : plan?.goal === "attack" ? 48 : SAFETY_ALLOWANCE;
  const floor = worstPayoff(matrix, safe) - allowance;
  for (let weight = 1; weight >= 0; weight -= 0.02) {
    const mixed = safe.map((probability, i) =>
      (1 - weight) * probability + weight * pure[i],
    );
    if (worstPayoff(matrix, mixed) >= floor) return mixed;
  }
  return safe;
}

export function sampleAction(
  matrix: MoveMatrix,
  policy: Policy,
  prediction?: Record<string, number>,
  random: () => number = Math.random,
  plan?: StrategicPlan | null,
): Action {
  const distribution = chooseDistribution(matrix, policy, prediction, plan);
  if (!distribution.length) throw new Error("No legal actions available");
  let choice = random();
  for (let i = 0; i < distribution.length; i++) {
    choice -= distribution[i];
    if (choice < 0) return matrix.actions[i];
  }
  return matrix.actions[matrix.actions.length - 1];
}
